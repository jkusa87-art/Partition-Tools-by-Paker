'use strict';
// Ikona i opis pliku bez rcedit – działa tak samo na Windows i na Linuksie.
// Manifest zostaje „asInvoker”, o zgodę administratora prosi administrator.js.
const fs = require('fs');
const path = require('path');

module.exports = async (context) => {
  if (context.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const { productFilename, version } = context.packager.appInfo;
  const file = path.join(context.appOutDir, `${productFilename}.exe`);
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(file), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  const icon = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  const group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icon.icons.map((i) => i.data));

  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  const [major, minor, patch] = version.split('.').map(Number);
  vi.setFileVersion(major, minor, patch, 0);
  vi.setProductVersion(major, minor, patch, 0);
  vi.setStringValues({ lang: 1033, codepage: 1200 }, {
    ProductName: productFilename, FileDescription: productFilename, CompanyName: 'PakerSoft',
    LegalCopyright: 'Copyright © 2026 PakerSoft (pakersoft.com)', InternalName: productFilename, OriginalFilename: `${productFilename}.exe`,
    FileVersion: version, ProductVersion: version
  });
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
};
