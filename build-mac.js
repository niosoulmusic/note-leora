const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const files = ['index.html', 'main.js', 'preload.js', 'renderer.js', 'store.js', 'styles.css', 'package.json', 'note-leora-icon.png', 'note-leora.icns'];
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-stage-'));
for (const f of files) fs.copyFileSync(path.join(__dirname, f), path.join(stage, f));
fs.mkdirSync(path.join(stage, 'node_modules'));
fs.cpSync(path.join(__dirname, 'node_modules', 'dompurify'), path.join(stage, 'node_modules', 'dompurify'), { recursive: true });
const version = require(path.join(__dirname, 'node_modules', 'electron', 'package.json')).version;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'note-leora-pack-'));
execSync(`npx --no electron-packager "${stage}" "Note Leora" --platform darwin --arch arm64 --no-prune --electron-version ${version} --app-bundle-id casa.leora.note-leora --out "${work}" --icon "${path.join(__dirname, 'note-leora.icns')}"`, { stdio: 'inherit' });
const appPath = path.join(work, 'Note Leora-darwin-arm64', 'Note Leora.app');
if (process.platform === 'darwin') {
  execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'inherit' });
}
console.log('App in ' + work);
