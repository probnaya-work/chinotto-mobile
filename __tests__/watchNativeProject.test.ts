import * as fs from 'fs';
import * as path from 'path';

const ios = path.join(__dirname, '..', 'ios');
const project = fs.readFileSync(path.join(ios, 'Chinotto.xcodeproj', 'project.pbxproj'), 'utf8');

// The Chinotto group is virtual: its source paths must include the actual subdirectory.
it.each(['WatchInbox.swift', 'WatchInboxModule.swift', 'WatchInboxModule.m'])(
  'resolves the iPhone Watch bridge source %s from the project directory',
  (filename) => {
    const escaped = filename.replace(/\./g, '\\.');
    const reference = project.match(new RegExp(
      `/\\* ${escaped} \\*/ = \\{isa = PBXFileReference;[^\\n]*?path = ([^;]+);`
    ));
    expect(reference).not.toBeNull();
    const relative = reference![1].replace(/^"|"$/g, '');
    expect(relative).toBe(`Chinotto/${filename}`);
    expect(fs.existsSync(path.resolve(ios, relative))).toBe(true);
  }
);

it('embeds the Watch app before scripts that read the compiled iPhone Info.plist', () => {
  // Info.plist processing reads the embedded Watch bundle. Putting the copy after
  // RNFB's Info.plist script makes each task wait for the other in Xcode's graph.
  const target = project.match(
    /\/\* Chinotto \*\/ = \{\s*isa = PBXNativeTarget;[\s\S]*?buildPhases = \(([\s\S]*?)\);/
  );
  expect(target).not.toBeNull();
  const phases = target![1];
  const embed = phases.indexOf('/* Embed Watch Content */');
  expect(embed).toBeGreaterThanOrEqual(0);
  for (const script of ['/* Bundle React Native code and images */', '/* [CP-User] [RNFB] Core Configuration */']) {
    expect(phases.indexOf(script)).toBeGreaterThan(embed);
  }
});
