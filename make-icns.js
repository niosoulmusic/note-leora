const { app, nativeImage } = require('electron');
const fs = require('fs');
app.whenReady().then(() => {
  const blocks = [['ic07',128],['ic08',256],['ic09',512],['ic10',1024],['ic11',32],['ic12',64],['ic13',256],['ic14',512]];
  const parts = [];
  for (const [type, size] of blocks) {
    const png = nativeImage.createFromPath(require('node:path').join(__dirname, 'note-leora-icon.png')).resize({width:size, height:size, quality:'best'}).toPNG();
    const lenBuf = Buffer.alloc(4); lenBuf.writeUInt32BE(png.length + 8);
    parts.push(Buffer.from(type), lenBuf, png);
    console.log(type, size, png.length);
  }
  const body = Buffer.concat(parts);
  const headerLen = Buffer.alloc(4); headerLen.writeUInt32BE(body.length + 8);
  fs.writeFileSync('note-leora.icns', Buffer.concat([Buffer.from('icns'), headerLen, body]));
  console.log('written', 8 + body.length);
});
