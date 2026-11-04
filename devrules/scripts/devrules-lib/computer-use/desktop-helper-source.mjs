// Swift source for the macOS desktop helper. It is compiled locally on first use
// (no downloaded binary) and reads the Accessibility tree, performs AX actions,
// and posts CGEvent mouse/keyboard input. Policy lives in the Node kernel and is
// passed in explicitly (for example the denied app list).

export const DESKTOP_HELPER_VERSION = 1;

export const DESKTOP_HELPER_SOURCE = String.raw`
import AppKit
import ApplicationServices
import Foundation

func emit(_ value: [String: Any]) -> Never {
  let data = try! JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
  FileHandle.standardOutput.write(data)
  exit(value["status"] as? String == "error" ? 2 : 0)
}
func fail(_ code: String, _ message: String) -> Never { emit(["status": "error", "code": code, "message": message]) }

var args = Array(CommandLine.arguments.dropFirst())
guard !args.isEmpty else { fail("invalid-argument", "missing command") }
let command = args.removeFirst()
var flags: [String: String] = [:]
var index = 0
while index < args.count {
  let key = args[index]
  guard key.hasPrefix("--") else { fail("invalid-argument", "unexpected argument \(key)") }
  let name = String(key.dropFirst(2))
  if ["prompt", "include-text", "menus"].contains(name) { flags[name] = "true"; index += 1; continue }
  guard index + 1 < args.count else { fail("invalid-argument", "missing value for \(key)") }
  flags[name] = args[index + 1]
  index += 2
}
func intFlag(_ name: String, _ fallback: Int) -> Int { Int(flags[name] ?? "") ?? fallback }
func doubleFlag(_ name: String) -> Double? { flags[name].flatMap(Double.init) }
let denied = Set((flags["deny"] ?? "").split(separator: ",").map(String.init))

func findApp(_ spec: String?) -> NSRunningApplication {
  let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
  guard let spec = spec, !spec.isEmpty else {
    guard let front = NSWorkspace.shared.frontmostApplication else { fail("app-not-found", "no frontmost application") }
    return front
  }
  let lowered = spec.lowercased()
  let match = apps.first { String($0.processIdentifier) == spec }
    ?? apps.first { $0.bundleIdentifier?.lowercased() == lowered }
    ?? apps.first { $0.localizedName?.lowercased() == lowered }
    ?? apps.first { ($0.localizedName?.lowercased() ?? "").contains(lowered) }
  guard let app = match else { fail("app-not-found", "no running application matches \(spec)") }
  return app
}
func checkAllowed(_ app: NSRunningApplication) {
  if let bundle = app.bundleIdentifier, denied.contains(bundle) {
    fail("app-denied", "\(app.localizedName ?? bundle) holds credentials or security settings; the user must operate it directly")
  }
}
func appInfo(_ app: NSRunningApplication) -> [String: Any] {
  ["name": app.localizedName ?? "", "bundleId": app.bundleIdentifier ?? "", "pid": Int(app.processIdentifier), "active": app.isActive, "hidden": app.isHidden]
}

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}
func text(_ element: AXUIElement, _ name: String) -> String {
  guard let value = attr(element, name) else { return "" }
  if let string = value as? String { return string }
  if let number = value as? NSNumber { return number.stringValue }
  return ""
}
func children(_ element: AXUIElement) -> [AXUIElement] { (attr(element, kAXChildrenAttribute) as? [AXUIElement]) ?? [] }
func frame(_ element: AXUIElement) -> CGRect? {
  guard let positionValue = attr(element, kAXPositionAttribute), let sizeValue = attr(element, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero, size = CGSize.zero
  AXValueGetValue(positionValue as! AXValue, .cgPoint, &point)
  AXValueGetValue(sizeValue as! AXValue, .cgSize, &size)
  return CGRect(origin: point, size: size)
}
func actions(_ element: AXUIElement) -> [String] {
  var names: CFArray?
  return AXUIElementCopyActionNames(element, &names) == .success ? ((names as? [String]) ?? []) : []
}
func clean(_ value: String, _ max: Int = 120) -> String {
  let collapsed = value.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
  return collapsed.count > max ? String(collapsed.prefix(max)) : collapsed
}
func nameOf(_ element: AXUIElement) -> String {
  for key in [kAXTitleAttribute as String, kAXDescriptionAttribute as String, "AXPlaceholderValue", kAXHelpAttribute as String] {
    let value = clean(text(element, key))
    if !value.isEmpty { return value }
  }
  if let titleElement = attr(element, kAXTitleUIElementAttribute) { return clean(text(titleElement as! AXUIElement, kAXValueAttribute)) }
  return ""
}

let interactiveRoles: Set<String> = [
  "AXButton", "AXCheckBox", "AXRadioButton", "AXTextField", "AXTextArea", "AXSecureTextField", "AXPopUpButton",
  "AXComboBox", "AXMenuButton", "AXMenuItem", "AXMenuBarItem", "AXLink", "AXSlider", "AXIncrementor", "AXDisclosureTriangle",
  "AXTab", "AXCell", "AXRow", "AXSearchField", "AXSwitch", "AXColorWell", "AXDateField",
]
let typeRoles: Set<String> = ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXSecureTextField", "AXDateField"]

func appElement(_ app: NSRunningApplication) -> AXUIElement {
  let element = AXUIElementCreateApplication(app.processIdentifier)
  AXUIElementSetMessagingTimeout(element, 1.5)
  return element
}
func roots(_ app: NSRunningApplication, includeMenuBar: Bool) -> [AXUIElement] {
  let element = appElement(app)
  // Chromium and Electron expose their tree only after this opt-in attribute is set.
  AXUIElementSetAttributeValue(element, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  var result: [AXUIElement] = []
  if let focused = attr(element, kAXFocusedWindowAttribute) { result.append(focused as! AXUIElement) }
  for window in (attr(element, kAXWindowsAttribute) as? [AXUIElement]) ?? [] where !result.contains(where: { CFEqual($0, window) }) {
    result.append(window)
  }
  if includeMenuBar, let menuBar = attr(element, kAXMenuBarAttribute) { result.append(menuBar as! AXUIElement) }
  return result
}
func resolve(_ app: NSRunningApplication, _ ref: String) -> AXUIElement {
  let parts = ref.split(separator: ".")
  guard let head = parts.first, head.hasPrefix("w"), let rootIndex = Int(head.dropFirst()) else { fail("invalid-argument", "invalid ref \(ref)") }
  let available = roots(app, includeMenuBar: true)
  guard rootIndex < available.count else { fail("stale-ref", "window for \(ref) is gone; take a new snapshot") }
  var element = available[rootIndex]
  for part in parts.dropFirst() {
    guard let childIndex = Int(part) else { fail("invalid-argument", "invalid ref \(ref)") }
    let list = children(element)
    guard childIndex < list.count else { fail("stale-ref", "element \(ref) is gone; take a new snapshot") }
    element = list[childIndex]
  }
  if let role = flags["expect-role"], text(element, kAXRoleAttribute) != role { fail("stale-ref", "element \(ref) changed role; take a new snapshot") }
  if let name = flags["expect-name"], nameOf(element) != name { fail("stale-ref", "element \(ref) changed name; take a new snapshot") }
  return element
}

func postMouse(_ point: CGPoint, button: String, count: Int) {
  let (down, up, cgButton): (CGEventType, CGEventType, CGMouseButton) = button == "right"
    ? (.rightMouseDown, .rightMouseUp, .right) : (.leftMouseDown, .leftMouseUp, .left)
  CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: point, mouseButton: cgButton)?.post(tap: .cghidEventTap)
  for click in 1...max(1, count) {
    for type in [down, up] {
      let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: cgButton)
      event?.setIntegerValueField(.mouseEventClickState, value: Int64(click))
      event?.post(tap: .cghidEventTap)
      // Give mirrored input time to consume each edge before the next one.
      usleep(50_000)
    }
  }
  // The helper exits after posting; allow the final mouse-up to be delivered.
  usleep(100_000)
}
func typeText(_ value: String) {
  let units = Array(value.utf16)
  var offset = 0
  while offset < units.count {
    let chunk = Array(units[offset..<min(offset + 16, units.count)])
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
      event?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
      event?.post(tap: .cghidEventTap)
    }
    offset += 16
    usleep(4000)
  }
}
let keyCodes: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
  "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
  "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44,
  "n": 45, "m": 46, ".": 47, "grave": 50, "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51,
  "escape": 53, "esc": 53, "forwarddelete": 117, "home": 115, "end": 119, "pageup": 116, "pagedown": 121,
  "left": 123, "right": 124, "down": 125, "up": 126, "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97,
]
func pressCombo(_ combo: String) {
  var parts = combo.lowercased().split(separator: "+").map { $0.trimmingCharacters(in: .whitespaces) }
  guard let keyName = parts.popLast(), let code = keyCodes[keyName] else { fail("invalid-argument", "unknown key in \(combo)") }
  var flagsMask: CGEventFlags = []
  for modifier in parts {
    switch modifier {
    case "cmd", "command", "meta": flagsMask.insert(.maskCommand)
    case "shift": flagsMask.insert(.maskShift)
    case "alt", "option", "opt": flagsMask.insert(.maskAlternate)
    case "ctrl", "control": flagsMask.insert(.maskControl)
    case "fn": flagsMask.insert(.maskSecondaryFn)
    default: fail("invalid-argument", "unknown modifier \(modifier)")
    }
  }
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
    event?.flags = flagsMask
    event?.post(tap: .cghidEventTap)
    usleep(50_000)
  }
  // Mirrored input must receive the release before this short-lived helper exits.
  usleep(100_000)
}
func requireTrusted() {
  if !AXIsProcessTrusted() { fail("accessibility-permission", "Accessibility permission is missing for the host application running this Agent") }
}

switch command {
case "status":
  if flags["prompt"] == "true" {
    _ = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
    _ = CGRequestScreenCaptureAccess()
  }
  emit(["status": "ok", "accessibility": AXIsProcessTrusted(), "screenRecording": CGPreflightScreenCaptureAccess(),
        "frontmost": NSWorkspace.shared.frontmostApplication.map(appInfo) ?? NSNull()])
case "apps":
  emit(["status": "ok", "apps": NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.map(appInfo)])
case "focus":
  let app = findApp(flags["app"]); checkAllowed(app)
  app.unhide()
  _ = app.activate(options: [])
  // Activation completion needs the AppKit run loop, not a blocking sleep.
  let activationDeadline = Date().addingTimeInterval(2)
  while !app.isActive && Date() < activationDeadline {
    RunLoop.current.run(until: Date().addingTimeInterval(0.05))
  }
  guard app.isActive else { fail("activation-failed", "The requested application did not become active") }
  emit(["status": "ok", "app": appInfo(app)])
case "windows":
  let app = findApp(flags["app"])
  let info = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []
  let windows = info.filter { ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ($0[kCGWindowLayer as String] as? Int) == 0 }
    .map { ["id": $0[kCGWindowNumber as String] ?? 0, "name": $0[kCGWindowName as String] ?? "", "bounds": $0[kCGWindowBounds as String] ?? [:]] }
  emit(["status": "ok", "app": appInfo(app), "windows": windows])
case "snapshot":
  requireTrusted()
  let app = findApp(flags["app"]); checkAllowed(app)
  let maxElements = intFlag("max", 150), maxDepth = intFlag("depth", 40), includeText = flags["include-text"] == "true"
  var elements: [[String: Any]] = []
  var visited = 0
  var truncated = false
  func walk(_ element: AXUIElement, _ ref: String, _ depth: Int) {
    if elements.count >= maxElements || visited > 6000 { truncated = true; return }
    visited += 1
    let role = text(element, kAXRoleAttribute)
    let available = actions(element)
    let interactive = interactiveRoles.contains(role) || available.contains(kAXPressAction as String)
    let isText = includeText && role == "AXStaticText"
    if (interactive || isText) && depth > 0 {
      var entry: [String: Any] = ["ref": ref, "role": role, "name": nameOf(element),
                                  "kind": typeRoles.contains(role) ? "type" : (isText && !interactive ? "text" : "click")]
      let subrole = text(element, kAXSubroleAttribute)
      if !subrole.isEmpty { entry["subrole"] = subrole }
      if role == "AXSecureTextField" { entry["value"] = "[hidden]" }
      else { let value = clean(text(element, kAXValueAttribute), 200); if !value.isEmpty { entry["value"] = value } }
      if let enabled = attr(element, kAXEnabledAttribute) as? Bool, !enabled { entry["disabled"] = true }
      if let focused = attr(element, kAXFocusedAttribute) as? Bool, focused { entry["focused"] = true }
      if let rect = frame(element) { entry["box"] = [Int(rect.minX), Int(rect.minY), Int(rect.width), Int(rect.height)] }
      if isText && (entry["name"] as? String ?? "").isEmpty && entry["value"] == nil { } else { elements.append(entry) }
    }
    if depth >= maxDepth { return }
    for (childIndex, child) in children(element).enumerated() { walk(child, "\(ref).\(childIndex)", depth + 1) }
  }
  let windowRoots = roots(app, includeMenuBar: flags["menus"] == "true")
  var windows: [[String: Any]] = []
  for (rootIndex, root) in windowRoots.enumerated() {
    windows.append(["ref": "w\(rootIndex)", "role": text(root, kAXRoleAttribute), "title": clean(text(root, kAXTitleAttribute))])
    walk(root, "w\(rootIndex)", 0)
  }
  emit(["status": "ok", "app": appInfo(app), "windows": windows, "elements": elements, "truncated": truncated])
case "press":
  requireTrusted()
  let app = findApp(flags["app"]); checkAllowed(app)
  guard let ref = flags["ref"] else { fail("invalid-argument", "press needs --ref") }
  let element = resolve(app, ref)
  let action = flags["action"] ?? (kAXPressAction as String)
  if AXUIElementPerformAction(element, action as CFString) == .success { emit(["status": "ok", "method": "ax-action", "action": action]) }
  guard let rect = frame(element) else { fail("action-failed", "element \(ref) has no action or frame") }
  _ = app.activate(options: [])
  usleep(120_000)
  postMouse(CGPoint(x: rect.midX, y: rect.midY), button: "left", count: 1)
  emit(["status": "ok", "method": "pointer", "point": [rect.midX, rect.midY]])
case "set-value":
  requireTrusted()
  let app = findApp(flags["app"]); checkAllowed(app)
  guard let ref = flags["ref"], let value = flags["text"] else { fail("invalid-argument", "set-value needs --ref and --text") }
  let element = resolve(app, ref)
  if text(element, kAXRoleAttribute) == "AXSecureTextField" { fail("secure-field", "secure text fields are operated by the user") }
  if AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, value as CFString) == .success {
    emit(["status": "ok", "method": "ax-value"])
  }
  _ = app.activate(options: [])
  AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
  usleep(120_000)
  pressCombo("cmd+a")
  typeText(value)
  emit(["status": "ok", "method": "keyboard"])
case "click":
  requireTrusted()
  guard let x = doubleFlag("x"), let y = doubleFlag("y") else { fail("invalid-argument", "click needs --x and --y") }
  if let front = NSWorkspace.shared.frontmostApplication { checkAllowed(front) }
  postMouse(CGPoint(x: x, y: y), button: flags["button"] ?? "left", count: intFlag("count", 1))
  emit(["status": "ok", "point": [x, y]])
case "type":
  requireTrusted()
  guard let value = flags["text"] else { fail("invalid-argument", "type needs --text") }
  if let front = NSWorkspace.shared.frontmostApplication { checkAllowed(front) }
  typeText(value)
  emit(["status": "ok", "characters": value.count])
case "key":
  requireTrusted()
  guard let combo = flags["combo"] else { fail("invalid-argument", "key needs --combo") }
  if let front = NSWorkspace.shared.frontmostApplication { checkAllowed(front) }
  pressCombo(combo)
  emit(["status": "ok", "combo": combo])
case "scroll":
  requireTrusted()
  if let x = doubleFlag("x"), let y = doubleFlag("y") {
    CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left)?.post(tap: .cghidEventTap)
  }
  let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2,
                      wheel1: Int32(intFlag("dy", -400)), wheel2: Int32(intFlag("dx", 0)), wheel3: 0)
  event?.post(tap: .cghidEventTap)
  emit(["status": "ok"])
default:
  fail("invalid-operation", "unknown command \(command)")
}
`;
