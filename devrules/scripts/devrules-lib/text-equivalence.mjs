export function equalIgnoringLineEndings(left, right) {
  return left.replaceAll('\r\n', '\n') === right.replaceAll('\r\n', '\n');
}
