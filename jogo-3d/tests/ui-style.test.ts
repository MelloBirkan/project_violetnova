import { expect, test } from 'bun:test';
import { Glob } from 'bun';

test('duas animações de arquivos diferentes não têm o mesmo nome: ele vale na página inteira, e a última apagaria a outra', async () => {
  const owner = new Map<string, string>();
  const src = `${import.meta.dir}/../src`;
  for (const file of new Glob('**/*.css').scanSync(src)) {
    for (const [, name] of (await Bun.file(`${src}/${file}`).text()).matchAll(/@keyframes ([\w-]+)/g)) {
      expect(`${name} em ${owner.get(name) ?? file}`).toBe(`${name} em ${file}`);
      owner.set(name, file);
    }
  }
  expect(owner.size).toBeGreaterThan(0);
});
