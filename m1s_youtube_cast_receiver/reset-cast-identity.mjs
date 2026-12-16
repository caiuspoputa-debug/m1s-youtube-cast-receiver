import fs from 'node:fs';
import path from 'node:path';
export function resetCastIdentityOnce(dir, enabled) {
  const marker = path.join(dir, '.cast-identity-reset-applied');
  if (!enabled) { fs.rmSync(marker, {force:true}); return null; }
  if (fs.existsSync(marker)) return null;
  const backup = fs.mkdtempSync(path.join(dir, 'cast-identity-backup-'));
  const files = fs.readdirSync(dir, {withFileTypes:true}).filter(e => e.isFile() && /^ytcr_.*\.json(?:\.tmp)?$/.test(e.name));
  for (const f of files) fs.copyFileSync(path.join(dir,f.name),path.join(backup,f.name));
  for (const f of files) fs.unlinkSync(path.join(dir,f.name));
  fs.writeFileSync(marker, path.basename(backup), {mode:0o600});
  return {count:files.length};
}
