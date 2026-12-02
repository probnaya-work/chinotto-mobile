import * as fs from 'fs';
import * as path from 'path';

/**
 * EAS remote credentials (bare workflow) resolve extension targets by walking
 * PBXTargetDependency from the app target — embed phases alone are not enough.
 */
describe('iOS share extension and EAS target graph', () => {
  it('Chinotto declares a PBXTargetDependency on expo-sharing-extension', () => {
    const pbxPath = path.join(__dirname, '..', 'ios', 'Chinotto.xcodeproj', 'project.pbxproj');
    const pbx = fs.readFileSync(pbxPath, 'utf8');

    expect(pbx).toMatch(
      /2B3C4D5E6F70819293A4B5C6 \/\* PBXTargetDependency \*\/ = \{\s*isa = PBXTargetDependency;\s*target = 8385E3AB3F8840F79F0E7FF6 \/\* expo-sharing-extension \*\/;/
    );

    expect(pbx).toMatch(
      /\/\* Chinotto \*\/ = \{[\s\S]*?dependencies = \(\s*8DB5384FEA3B4F88B968BFC5 \/\* PBXTargetDependency \*\/,\s*2B3C4D5E6F70819293A4B5C6 \/\* PBXTargetDependency \*\/,[^)]*\);[\s\S]*?productType = "com\.apple\.product-type\.application";/
    );
  });

  it('compiles the same inbox into the app and the extension, with the bridge in the app only', () => {
    const iosPath = path.join(__dirname, '..', 'ios');
    const pbx = fs.readFileSync(path.join(iosPath, 'Chinotto.xcodeproj', 'project.pbxproj'), 'utf8');
    const app = pbx.match(/= \{\n\s*isa = PBXSourcesBuildPhase;[^}]*AppDelegate\.swift in Sources[^}]*}/)?.[0];
    const extension = pbx.match(/= \{\n\s*isa = PBXSourcesBuildPhase;[^}]*ShareIntoViewController\.swift in Sources[^}]*}/)?.[0];
    expect(app).toContain('ShareInbox.swift in Sources');
    expect(app).toContain('ShareInboxBridge.swift in Sources');
    expect(app).toContain('ShareInboxBridge.m in Sources');
    expect(extension).toContain('ShareInbox.swift in Sources');
    expect(extension).not.toContain('ShareInboxBridge');
    expect(fs.existsSync(path.join(iosPath, 'Chinotto', 'ShareInbox.swift'))).toBe(true);
  });
});
