import os from 'node:os';
import path from 'node:path';

export function skillsTransactionRoot(options = {}) {
  if (options.transactionRoot) return path.resolve(options.transactionRoot);
  if (process.env.DEVRULES_SKILLS_TRANSACTION_ROOT) {
    return path.resolve(process.env.DEVRULES_SKILLS_TRANSACTION_ROOT);
  }
  return path.join(os.homedir(), '.config', 'devrules', 'skills-transactions');
}

export function skillsAuthorityBackupRoot(options = {}) {
  if (options.backupRoot) return path.resolve(options.backupRoot);
  if (process.env.DEVRULES_SKILLS_AUTHORITY_BACKUP_ROOT) {
    return path.resolve(process.env.DEVRULES_SKILLS_AUTHORITY_BACKUP_ROOT);
  }
  return path.join(os.homedir(), '.config', 'devrules', 'skills-authority-backups');
}

export function skillsProfileBackupRoot(options = {}) {
  if (options.backupRoot) return path.resolve(options.backupRoot);
  if (process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT) {
    return path.resolve(process.env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT);
  }
  return path.join(os.homedir(), '.config', 'devrules', 'skills-profile-backups');
}
