import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadAppleSigningRegistryFiles, validateAppleSigningRegistry } from './apple-signing-registry.mjs';

const PROFILE_EXTENSION = /\.(?:mobileprovision|provisionprofile)$/i;
const CERTIFICATE_EXTENSION = /\.(?:cer|crt|der)$/i;
const PRIVATE_KEY_BUNDLE_EXTENSION = /\.(?:p12|pfx)$/i;
const API_PRIVATE_KEY_EXTENSION = /\.p8$/i;
const APPLE_TRANSFER_EXTENSION = /\.(?:mobileprovision|provisionprofile|cer|crt|der|p12|pfx|p8)$/i;
const PROJECT_REF = /^[a-z0-9][a-z0-9._-]*$/;
const APPLE_IDENTIFIER = /^[A-Z0-9]{10}$/;
const PROFILE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function sha256(filePath) {
  const content = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

function extractPlistValue(plist, key) {
  const result = spawnSync('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', '-'], {
    input: plist,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`unable to read ${key} from provisioning profile`);
  return String(result.stdout).trim();
}

export async function decodeMobileProvision(sourcePath) {
  if (process.platform !== 'darwin') {
    throw new Error('provisioning-profile decoding requires macOS security and plutil');
  }
  const decoded = spawnSync('/usr/bin/security', ['cms', '-D', '-i', sourcePath], {
    encoding: null,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (decoded.status !== 0) throw new Error('unable to decode provisioning profile with macOS security');
  return {
    uuid: extractPlistValue(decoded.stdout, 'UUID'),
    name: extractPlistValue(decoded.stdout, 'Name'),
  };
}

export async function inspectPublicCertificate(sourcePath) {
  const baseArguments = ['x509', '-in', sourcePath, '-noout', '-serial', '-fingerprint', '-sha1', '-subject', '-nameopt', 'RFC2253'];
  let inspected = spawnSync('/usr/bin/openssl', [...baseArguments.slice(0, 1), '-inform', 'DER', ...baseArguments.slice(1)], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
  });
  if (inspected.status !== 0) {
    inspected = spawnSync('/usr/bin/openssl', baseArguments, { encoding: 'utf8', maxBuffer: 1024 * 1024 });
  }
  if (inspected.status !== 0) throw new Error('unable to parse public certificate');
  const output = String(inspected.stdout);
  const subject = output.match(/^subject=(.+)$/mi)?.[1]?.trim() || '';
  const serialNumber = output.match(/^serial=([0-9A-F]+)$/mi)?.[1]?.toUpperCase() || '';
  const fingerprint = output.match(/^sha1 Fingerprint=([0-9A-F:]+)$/mi)?.[1]?.replaceAll(':', '').toUpperCase() || '';
  const teamId = subject.match(/(?:^|,)OU=([^,]+)/)?.[1]?.trim() || '';
  const certificateId = subject.match(/(?:^|,)UID=([^,]+)/)?.[1]?.trim() || '';
  if (!serialNumber || !fingerprint || !teamId || !certificateId) {
    throw new Error('public certificate is missing Apple Team or certificate identity metadata');
  }
  return { teamId, certificateId, serialNumber, fingerprint };
}

async function requireRegularProfile(sourcePath) {
  if (!PROFILE_EXTENSION.test(sourcePath)) {
    throw new Error('source must end in .mobileprovision or .provisionprofile');
  }
  const stat = await fs.lstat(sourcePath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('source must be a regular file, not a symlink or directory');
  }
}

async function requireRegularArtifact(sourcePath, extension, description) {
  if (!extension.test(sourcePath)) throw new Error(`source must be ${description}`);
  const stat = await fs.lstat(sourcePath);
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('source must be a regular file, not a symlink or directory');
  }
}

async function existingHash(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`destination is not a regular file: ${filePath}`);
    }
    return await sha256(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function ensureProtectedDirectory(directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fs.lstat(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`protected path is not a directory: ${directory}`);
  }
  await fs.chmod(directory, 0o700);
}

async function copyVerifiedExclusive(source, destination, expectedHash) {
  const temporary = path.join(
    path.dirname(destination),
    `.${path.basename(destination)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fs.copyFile(source, temporary, fs.constants.COPYFILE_EXCL);
    await fs.chmod(temporary, 0o600);
    if (await sha256(temporary) !== expectedHash) {
      throw new Error(`copied bytes do not match source: ${destination}`);
    }
    await fs.link(temporary, destination);
  } finally {
    await fs.unlink(temporary).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
  }
}

function safeDuplicateName(uuid, sourcePath) {
  const base = path.basename(sourcePath).replace(/[^a-zA-Z0-9._() -]/g, '_');
  return `${uuid}--${base}`;
}

function safeTransferName(sourcePath) {
  return path.basename(sourcePath).replace(/[^a-zA-Z0-9._() -]/g, '_');
}

function isWithin(candidate, directory) {
  const relative = path.relative(directory, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function resolvedDirectory(directory) {
  try {
    return await fs.realpath(directory);
  } catch (error) {
    if (error?.code === 'ENOENT') return directory;
    throw error;
  }
}

async function chooseDuplicatePath(duplicatesDirectory, uuid, sourcePath) {
  const parsed = path.parse(safeDuplicateName(uuid, sourcePath));
  for (let index = 0; index < 10_000; index += 1) {
    const suffix = index === 0 ? '' : `-${index + 1}`;
    const candidate = path.join(duplicatesDirectory, `${parsed.name}${suffix}${parsed.ext}`);
    if (await existingHash(candidate) === null) return candidate;
  }
  throw new Error('unable to allocate a unique duplicate archive path');
}

async function chooseNamedPath(directory, preferredName) {
  const parsed = path.parse(preferredName);
  for (let index = 0; index < 10_000; index += 1) {
    const suffix = index === 0 ? '' : `-${index + 1}`;
    const candidate = path.join(directory, `${parsed.name}${suffix}${parsed.ext}`);
    if (await existingHash(candidate) === null) return candidate;
  }
  throw new Error('unable to allocate a unique protected artifact path');
}

async function requireOutsideProtectedRoot(sourcePath, secureRoot) {
  const sourceRealpath = await fs.realpath(sourcePath);
  if (isWithin(sourceRealpath, await resolvedDirectory(secureRoot))) {
    throw new Error('source is already inside the protected Apple-signing root');
  }
}

async function verifyCertificateRegistry(context, teamId, certificate) {
  if (!context.registryRoot) return { verified: false, reason: 'registry-unavailable' };
  let loaded;
  try {
    loaded = await loadAppleSigningRegistryFiles({ registryRoot: context.registryRoot, team: teamId });
  } catch {
    return { verified: false, reason: 'registry-unavailable' };
  }
  if (loaded.errors.length) return { verified: false, reason: 'registry-invalid' };
  if (!loaded.records.length) return { verified: false, reason: 'team-not-registered' };
  if (loaded.records.length !== 1) return { verified: false, reason: 'team-registry-ambiguous' };

  const { record, filePath } = loaded.records[0];
  let validation;
  try {
    validation = validateAppleSigningRegistry(record, { filePath });
  } catch {
    return { verified: false, reason: 'registry-invalid' };
  }
  if (!validation.valid || record.status === 'blocked') {
    return { verified: false, reason: 'registry-invalid' };
  }
  const matches = (Array.isArray(record.certificates) ? record.certificates : [])
    .filter((entry) => entry.certificateId === certificate.certificateId);
  if (!matches.length) return { verified: false, reason: 'certificate-not-registered' };
  if (matches.length !== 1) return { verified: false, reason: 'certificate-record-ambiguous' };
  const registered = matches[0];
  if (registered.lifecycleStatus !== 'active') return { verified: false, reason: 'certificate-not-active' };
  const serialNumber = String(registered.serialNumber || '').toUpperCase();
  const fingerprint = String(registered.publicFingerprint || '').toUpperCase();
  if (!serialNumber || !fingerprint
    || serialNumber !== String(certificate.serialNumber || '').toUpperCase()
    || fingerprint !== String(certificate.fingerprint || '').toUpperCase()) {
    return { verified: false, reason: 'certificate-identity-mismatch' };
  }
  return { verified: true, reason: 'registry-identity-match' };
}

async function archiveCertificate(options, context) {
  if (!options.source) throw new Error('signing-artifact archive-certificate requires --source <path>');
  const sourcePath = path.resolve(String(options.source));
  const teamId = String(options.team || options['team-id'] || '').trim();
  const certificateId = String(options.certificate || options['certificate-id'] || '').trim();
  if (!APPLE_IDENTIFIER.test(teamId)) throw new Error('archive-certificate requires a 10-character --team <TEAM_ID>');
  if (!APPLE_IDENTIFIER.test(certificateId)) throw new Error('archive-certificate requires a 10-character --certificate-id <CERTIFICATE_ID>');
  await requireRegularArtifact(sourcePath, CERTIFICATE_EXTENSION, 'a .cer, .crt, or .der certificate');
  const inspect = context.inspectCertificate || inspectPublicCertificate;
  const certificate = await inspect(sourcePath);
  if (certificate.teamId !== teamId) throw new Error(`certificate Team ID does not match --team ${teamId}`);
  if (certificate.certificateId !== certificateId) {
    throw new Error(`certificate identity does not match --certificate-id ${certificateId}`);
  }
  const secureRoot = path.resolve(String(options.root || path.join(os.homedir(), '.codex', 'secure-artifacts', 'apple-signing')));
  await requireOutsideProtectedRoot(sourcePath, secureRoot);
  const registryCheck = options.unverified === true
    ? { verified: false, reason: 'explicitly-unverified' }
    : await verifyCertificateRegistry(context, teamId, { ...certificate, certificateId });
  const registryMatched = registryCheck.verified;
  const teamCertificatesDirectory = path.join(secureRoot, 'teams', teamId, 'certificates');
  const certificateDirectory = registryMatched
    ? teamCertificatesDirectory
    : path.join(teamCertificatesDirectory, 'unresolved');
  const duplicatesDirectory = path.join(certificateDirectory, 'duplicates');
  const extension = path.extname(sourcePath).toLowerCase();
  const canonicalPath = path.join(certificateDirectory, `${certificateId}${extension}`);
  const sourceHash = await sha256(sourcePath);
  const canonicalHash = await existingHash(canonicalPath);
  if (canonicalHash !== null && canonicalHash !== sourceHash) {
    throw new Error(`certificate archive already contains different bytes for ${certificateId}${extension}`);
  }
  const duplicate = canonicalHash === sourceHash;
  const archivePath = duplicate
    ? await chooseNamedPath(duplicatesDirectory, `${certificateId}--${safeTransferName(sourcePath)}`)
    : canonicalPath;
  const result = {
    schemaVersion: 1,
    action: 'archive-certificate',
    status: options.apply ? 'applied' : 'ready',
    applied: options.apply === true,
    teamId,
    certificateId,
    registryMatched,
    registryMatchReason: registryCheck.reason,
    certificate: {
      serialNumber: certificate.serialNumber,
      fingerprint: certificate.fingerprint,
    },
    source: sourcePath,
    duplicate,
    archivePath,
    secureRoot,
  };
  if (!options.apply) return result;
  for (const directory of [secureRoot, path.join(secureRoot, 'teams'), path.join(secureRoot, 'teams', teamId), teamCertificatesDirectory, certificateDirectory, duplicatesDirectory]) {
    await ensureProtectedDirectory(directory);
  }
  await copyVerifiedExclusive(sourcePath, archivePath, sourceHash);
  if (await sha256(archivePath) !== sourceHash) throw new Error('protected certificate verification failed');
  await fs.unlink(sourcePath);
  result.sourceRemovedAfterVerification = true;
  return result;
}

async function quarantinePrivateKeyBundle(options) {
  if (!options.source) throw new Error('signing-artifact quarantine-private-key requires --source <path>');
  const sourcePath = path.resolve(String(options.source));
  const teamId = String(options.team || options['team-id'] || '').trim();
  if (!APPLE_IDENTIFIER.test(teamId)) throw new Error('quarantine-private-key requires a 10-character --team <TEAM_ID>');
  await requireRegularArtifact(sourcePath, PRIVATE_KEY_BUNDLE_EXTENSION, 'a .p12 or .pfx private-key bundle');
  const secureRoot = path.resolve(String(options.root || path.join(os.homedir(), '.codex', 'secure-artifacts', 'apple-signing')));
  await requireOutsideProtectedRoot(sourcePath, secureRoot);
  const quarantineDirectory = path.join(secureRoot, 'teams', teamId, 'private-key-recovery', 'unverified');
  const quarantinePath = await chooseNamedPath(quarantineDirectory, safeTransferName(sourcePath));
  const sourceHash = await sha256(sourcePath);
  const result = {
    schemaVersion: 1,
    action: 'quarantine-private-key',
    status: options.apply ? 'applied' : 'ready',
    applied: options.apply === true,
    teamId,
    source: sourcePath,
    quarantinePath,
    identityVerified: false,
    secureRoot,
  };
  if (!options.apply) return result;
  for (const directory of [secureRoot, path.join(secureRoot, 'teams'), path.join(secureRoot, 'teams', teamId), path.join(secureRoot, 'teams', teamId, 'private-key-recovery'), quarantineDirectory]) {
    await ensureProtectedDirectory(directory);
  }
  await copyVerifiedExclusive(sourcePath, quarantinePath, sourceHash);
  if (await sha256(quarantinePath) !== sourceHash) throw new Error('protected private-key bundle verification failed');
  await fs.unlink(sourcePath);
  result.sourceRemovedAfterVerification = true;
  return result;
}

async function quarantineApiPrivateKey(options) {
  if (!options.source) throw new Error('signing-artifact quarantine-api-key requires --source <path>');
  const sourcePath = path.resolve(String(options.source));
  const keyId = String(options.key || options['key-id'] || '').trim();
  if (!APPLE_IDENTIFIER.test(keyId)) throw new Error('quarantine-api-key requires a 10-character --key-id <KEY_ID>');
  await requireRegularArtifact(sourcePath, API_PRIVATE_KEY_EXTENSION, 'a .p8 App Store Connect private key');
  const secureRoot = path.resolve(String(options.root || path.join(os.homedir(), '.codex', 'secure-artifacts', 'apple-signing')));
  await requireOutsideProtectedRoot(sourcePath, secureRoot);
  const quarantineDirectory = path.join(secureRoot, 'api-key-recovery', 'unverified');
  const quarantinePath = await chooseNamedPath(quarantineDirectory, `AuthKey_${keyId}.p8`);
  const sourceHash = await sha256(sourcePath);
  const result = {
    schemaVersion: 1,
    action: 'quarantine-api-key',
    status: options.apply ? 'applied' : 'ready',
    applied: options.apply === true,
    keyId,
    source: sourcePath,
    quarantinePath,
    identityVerified: false,
    recoveryStateAdvanced: false,
    secureRoot,
  };
  if (!options.apply) return result;
  for (const directory of [secureRoot, path.join(secureRoot, 'api-key-recovery'), quarantineDirectory]) {
    await ensureProtectedDirectory(directory);
  }
  await copyVerifiedExclusive(sourcePath, quarantinePath, sourceHash);
  if (await sha256(quarantinePath) !== sourceHash) throw new Error('protected API private-key verification failed');
  await fs.unlink(sourcePath);
  result.sourceRemovedAfterVerification = true;
  return result;
}

async function installArtifact(options, context) {
  if (!options.source) throw new Error('signing-artifact install requires --source <path>');
  const sourcePath = path.resolve(String(options.source));
  const projectRef = String(options.project || '').trim();
  if (!PROJECT_REF.test(projectRef)) {
    throw new Error('signing-artifact install requires a safe lowercase --project <project-ref>');
  }
  await requireRegularProfile(sourcePath);

  const decode = context.decodeProfile || decodeMobileProvision;
  const profile = await decode(sourcePath);
  if (!PROFILE_UUID.test(profile.uuid || '')) throw new Error('decoded profile UUID is invalid');

  const secureRoot = path.resolve(String(options.root || path.join(os.homedir(), '.codex', 'secure-artifacts', 'apple-signing')));
  const profilesDirectory = path.resolve(String(
    options.profilesDirectory
      || options['profiles-dir']
      || path.join(os.homedir(), 'Library', 'Developer', 'Xcode', 'UserData', 'Provisioning Profiles'),
  ));
  const sourceRealpath = await fs.realpath(sourcePath);
  if (isWithin(sourceRealpath, await resolvedDirectory(secureRoot))) {
    throw new Error('source is already inside the protected Apple-signing root');
  }
  if (isWithin(sourceRealpath, await resolvedDirectory(profilesDirectory))) {
    throw new Error('source is already inside the Xcode provisioning-profile directory');
  }
  const projectDirectory = path.join(secureRoot, 'projects', projectRef, 'provisioning-profiles');
  const duplicatesDirectory = path.join(projectDirectory, 'duplicates');
  const canonicalArchive = path.join(projectDirectory, `${profile.uuid}.mobileprovision`);
  const installedPath = path.join(profilesDirectory, `${profile.uuid}.mobileprovision`);
  const archiveOnly = options.archiveOnly === true || options['archive-only'] === true;
  const sourceHash = await sha256(sourcePath);
  const archiveHash = await existingHash(canonicalArchive);
  if (archiveHash !== null && archiveHash !== sourceHash) {
    throw new Error(`archive already contains different bytes for profile UUID ${profile.uuid}`);
  }
  const installedHash = archiveOnly ? null : await existingHash(installedPath);
  if (!archiveOnly && installedHash !== null && installedHash !== sourceHash) {
    throw new Error(`Xcode profile path already contains different bytes for UUID ${profile.uuid}`);
  }
  const duplicate = archiveHash === sourceHash;
  const archivePath = duplicate
    ? await chooseDuplicatePath(duplicatesDirectory, profile.uuid, sourcePath)
    : canonicalArchive;
  const result = {
    schemaVersion: 1,
    action: 'install',
    status: options.apply ? 'applied' : 'ready',
    applied: options.apply === true,
    projectRef,
    profile: { uuid: profile.uuid, name: profile.name || '' },
    source: sourcePath,
    sourceHash,
    duplicate,
    archiveOnly,
    archivePath,
    installedPath: archiveOnly ? null : installedPath,
    secureRoot,
  };
  if (!options.apply) return result;

  for (const directory of [secureRoot, path.join(secureRoot, 'projects'), path.join(secureRoot, 'projects', projectRef), projectDirectory, duplicatesDirectory]) {
    await ensureProtectedDirectory(directory);
  }
  if (!archiveOnly) await fs.mkdir(profilesDirectory, { recursive: true });

  if (!archiveOnly) {
    if (installedHash === null) await copyVerifiedExclusive(sourcePath, installedPath, sourceHash);
    await fs.chmod(installedPath, 0o600);
    if (await sha256(installedPath) !== sourceHash) throw new Error('installed profile verification failed');
  }

  await copyVerifiedExclusive(sourcePath, archivePath, sourceHash);
  if (await sha256(archivePath) !== sourceHash) throw new Error('protected archive verification failed');
  await fs.unlink(sourcePath);
  result.sourceRemovedAfterVerification = true;
  return result;
}

async function auditDownloads(options) {
  const downloads = path.resolve(String(options.downloads || path.join(os.homedir(), 'Downloads')));
  const entries = await fs.readdir(downloads, { withFileTypes: true });
  const files = entries
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && APPLE_TRANSFER_EXTENSION.test(entry.name))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
  return {
    schemaVersion: 1,
    action: 'audit',
    status: files.length === 0 ? 'pass' : 'fail',
    downloads,
    count: files.length,
    files,
  };
}

export async function runAppleSigningArtifactCommand(action, options = {}, context = {}) {
  if (action === 'install') return installArtifact(options, context);
  if (action === 'archive-certificate') return archiveCertificate(options, context);
  if (action === 'quarantine-private-key') return quarantinePrivateKeyBundle(options);
  if (action === 'quarantine-api-key') return quarantineApiPrivateKey(options);
  if (action === 'audit') return auditDownloads(options);
  throw new Error(`unsupported Apple signing artifact action: ${action}`);
}

export function renderAppleSigningArtifactResult(result) {
  if (result.action === 'audit') {
    const lines = [`Apple signing artifact audit: ${result.status} (${result.count} transfer artifact${result.count === 1 ? '' : 's'})`];
    for (const file of result.files) lines.push(`- ${file}`);
    return lines.join('\n');
  }
  if (result.action === 'archive-certificate') {
    return [
      `Apple certificate archive: ${result.status}`,
      `team=${result.teamId} certificate=${result.certificateId} registryMatched=${result.registryMatched} reason=${result.registryMatchReason} duplicate=${result.duplicate}`,
      `archive=${result.archivePath}`,
    ].join('\n');
  }
  if (result.action === 'quarantine-private-key') {
    return [
      `Apple private-key recovery quarantine: ${result.status}`,
      `team=${result.teamId} identityVerified=false`,
      `quarantine=${result.quarantinePath}`,
    ].join('\n');
  }
  if (result.action === 'quarantine-api-key') {
    return [
      `Apple API private-key recovery quarantine: ${result.status}`,
      `key=${result.keyId} identityVerified=false recoveryStateAdvanced=false`,
      `quarantine=${result.quarantinePath}`,
    ].join('\n');
  }
  return [
    `Apple signing artifact install: ${result.status}`,
    `project=${result.projectRef} uuid=${result.profile.uuid} duplicate=${result.duplicate}`,
    `archive=${result.archivePath}`,
    `installed=${result.installedPath || 'not requested (archive-only)'}`,
  ].join('\n');
}

export function appleSigningArtifactCommandFailed(result) {
  return result.status === 'fail';
}
