import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { findGTestSourceLocation, selectSourceTextDecodings } from '../src/services/gtestSourceLocator';

describe('gtest source locator', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cmakerunner-gtest-source-'));

  after(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('finds a concrete GoogleTest macro in target sources', async () => {
    const sourcePath = path.join(tempRoot, 'math_test.cpp');
    fs.writeFileSync(sourcePath, [
      '#include <gtest/gtest.h>',
      '',
      'TEST_F(MathTest, Adds) {',
      '  ASSERT_EQ(2, 1 + 1);',
      '}',
    ].join('\n'));

    const location = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Adds', filter: 'MathTest.Adds' },
      [sourcePath],
    );

    assert.deepStrictEqual(location, {
      filePath: sourcePath,
      line: 2,
      character: 0,
    });
  });

  it('matches typed and parameterized suite names reported with suffixes', async () => {
    const sourcePath = path.join(tempRoot, 'typed_test.cc');
    fs.writeFileSync(sourcePath, [
      '#include <gtest/gtest.h>',
      '',
      'TYPED_TEST(',
      '  TypedSuite,',
      '  Works',
      ') {',
      '  SUCCEED();',
      '}',
    ].join('\n'));

    const location = await findGTestSourceLocation(
      { suite: 'TypedSuite/0', name: 'Works', filter: 'TypedSuite/0.Works' },
      [sourcePath],
    );

    assert.strictEqual(location?.filePath, sourcePath);
    assert.strictEqual(location?.line, 2);
  });

  it('matches value-parameterized test names reported with instance suffixes', async () => {
    const sourcePath = path.join(tempRoot, 'parameterized_test.cpp');
    fs.writeFileSync(sourcePath, [
      '#include <gtest/gtest.h>',
      '',
      'TEST_P(MathFixture, Adds) {',
      '  ASSERT_TRUE(true);',
      '}',
    ].join('\n'));

    const location = await findGTestSourceLocation(
      { suite: 'AllInputs/MathFixture', name: 'Adds/0', filter: 'AllInputs/MathFixture.Adds/0' },
      [sourcePath],
    );

    assert.strictEqual(location?.filePath, sourcePath);
    assert.strictEqual(location?.line, 2);
  });

  it('finds macros in GBK encoded source files', async () => {
    const sourcePath = path.join(tempRoot, 'gbk_test.cpp');
    const gbkComment = Buffer.from([0x2f, 0x2f, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x0a]);
    const asciiSource = Buffer.from([
      'TEST(MathTest, Adds) {',
      '  ASSERT_TRUE(true);',
      '}',
    ].join('\n'));
    fs.writeFileSync(sourcePath, Buffer.concat([gbkComment, asciiSource]));

    const location = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Adds', filter: 'MathTest.Adds' },
      [sourcePath],
    );

    assert.strictEqual(location?.filePath, sourcePath);
    assert.strictEqual(location?.line, 1);
  });

  it('ignores missing files and non-C/C++ sources', async () => {
    const notesPath = path.join(tempRoot, 'notes.txt');
    fs.writeFileSync(notesPath, 'TEST(MathTest, Adds) {}\n');

    const location = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Adds', filter: 'MathTest.Adds' },
      [path.join(tempRoot, 'missing.cpp'), notesPath],
    );

    assert.strictEqual(location, undefined);
  });

  it('reports precise positions for multiple macros in one file', async () => {
    const sourcePath = path.join(tempRoot, 'dense_test.cpp');
    fs.writeFileSync(sourcePath, [
      '#include <gtest/gtest.h>',
      'TEST(MathTest, First) {}',
      '  TEST(MathTest, Second) {}',
      '// comment',
      'TEST_P(MathTest, Third) {',
      '  TEST_F(MathTest, Fourth) {}',
      '}',
    ].join('\n'));

    const first = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'First', filter: 'MathTest.First' },
      [sourcePath],
    );
    assert.deepStrictEqual(first, { filePath: sourcePath, line: 1, character: 0 });

    const second = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Second', filter: 'MathTest.Second' },
      [sourcePath],
    );
    assert.deepStrictEqual(second, { filePath: sourcePath, line: 2, character: 2 });

    const third = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Third', filter: 'MathTest.Third' },
      [sourcePath],
    );
    assert.deepStrictEqual(third, { filePath: sourcePath, line: 4, character: 0 });

    const fourth = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Fourth', filter: 'MathTest.Fourth' },
      [sourcePath],
    );
    assert.deepStrictEqual(fourth, { filePath: sourcePath, line: 5, character: 2 });
  });

  it('reports positions in CRLF files', async () => {
    const sourcePath = path.join(tempRoot, 'crlf_test.cpp');
    fs.writeFileSync(sourcePath, [
      '#include <gtest/gtest.h>',
      '',
      'TEST(MathTest, Adds) {}',
      'TEST(MathTest, Sub) {}',
    ].join('\r\n'));

    const sub = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Sub', filter: 'MathTest.Sub' },
      [sourcePath],
    );
    assert.deepStrictEqual(sub, { filePath: sourcePath, line: 3, character: 0 });
  });

  it('finds macros in UTF-8 files that contain a NUL byte', async () => {
    const sourcePath = path.join(tempRoot, 'nul_test.cpp');
    fs.writeFileSync(sourcePath, Buffer.from('// note\0 \nTEST(MathTest, Adds) {}\n', 'utf8'));

    const location = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'Adds', filter: 'MathTest.Adds' },
      [sourcePath],
    );

    assert.deepStrictEqual(location, { filePath: sourcePath, line: 1, character: 0 });
  });

  it('keeps line numbers correct after a multiline macro', async () => {
    const sourcePath = path.join(tempRoot, 'multiline_test.cpp');
    fs.writeFileSync(sourcePath, [
      'TYPED_TEST(',
      '  TypedSuite,',
      '  Works',
      ') {}',
      'TEST(MathTest, After) {}',
    ].join('\n'));

    const after = await findGTestSourceLocation(
      { suite: 'MathTest', name: 'After', filter: 'MathTest.After' },
      [sourcePath],
    );
    assert.deepStrictEqual(after, { filePath: sourcePath, line: 4, character: 0 });
  });

  describe('selectSourceTextDecodings', () => {
    it('decodes ASCII-compatible content exactly once', () => {
      const source = 'TEST(MathTest, Adds) {}\n';
      const decodings = selectSourceTextDecodings(Buffer.from(source, 'utf8'));

      assert.deepStrictEqual(decodings, [source]);
    });

    it('decodes UTF-8 content with multibyte text exactly once', () => {
      const source = '// 中文注释\nTEST(MathTest, Adds) {}\n';
      const decodings = selectSourceTextDecodings(Buffer.from(source, 'utf8'));

      assert.deepStrictEqual(decodings, [source]);
    });

    it('falls back to gb18030 for GBK encoded content', () => {
      const gbkComment = Buffer.from([0x2f, 0x2f, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x0a]);
      const asciiSource = Buffer.from('TEST(MathTest, Adds) {}\n', 'utf8');

      const decodings = selectSourceTextDecodings(Buffer.concat([gbkComment, asciiSource]));

      assert.deepStrictEqual(decodings, ['// 中文\nTEST(MathTest, Adds) {}\n']);
    });

    it('decodes BOM-less UTF-16LE content', () => {
      const source = '// 注释\nTEST(MathTest, Adds) {}\n';

      const decodings = selectSourceTextDecodings(Buffer.from(source, 'utf16le'));

      assert.ok(decodings.includes(source));
    });

    it('strips a UTF-8 BOM and decodes once', () => {
      const bom = Buffer.from([0xef, 0xbb, 0xbf]);
      const source = Buffer.from('TEST(MathTest, Adds) {}\n', 'utf8');

      const decodings = selectSourceTextDecodings(Buffer.concat([bom, source]));

      assert.deepStrictEqual(decodings, ['TEST(MathTest, Adds) {}\n']);
    });
  });
});
