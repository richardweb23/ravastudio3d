import test from 'node:test';
import assert from 'node:assert/strict';
import { productThumbnails } from './productThumbnails.ts';

test('miniaturas respeitam vínculo e ordem, ignorando envios e exclusões pendentes', () => {
  const images = [
    { id: 'b', material_id: 'produto-a', estado: 'pronta', ordem: 2, miniatura: 'a/segunda.webp' },
    { id: 'c', material_id: 'produto-a', estado: 'enviando', ordem: 0, miniatura: 'a/envio.webp' },
    { id: 'd', material_id: 'produto-b', estado: 'excluindo', ordem: 0, miniatura: 'b/excluida.webp' },
    { id: 'a', material_id: 'produto-a', estado: 'pronta', ordem: 1, miniatura: 'a/primeira.webp' },
    { id: 'e', material_id: 'produto-b', estado: 'pronta', ordem: 5, miniatura: 'b/foto.webp' },
  ];
  const original = structuredClone(images);
  assert.deepEqual(productThumbnails(images), { 'produto-a': 'a/primeira.webp', 'produto-b': 'b/foto.webp' });
  assert.deepEqual(images, original);
  assert.deepEqual(productThumbnails([]), {});
  assert.deepEqual(productThumbnails(images.filter(image => image.estado !== 'pronta')), {});
});

test('reordenar, substituir e remover a capa muda a miniatura selecionada', () => {
  const first = { id: 'a', material_id: 'p', estado: 'pronta', ordem: 0, miniatura: 'first.webp' };
  const second = { ...first, id: 'b', miniatura: 'second.webp' };
  assert.equal(productThumbnails([second, first]).p, 'first.webp');
  assert.equal(productThumbnails([{ ...first, ordem: 1 }, second]).p, 'second.webp');
  assert.equal(productThumbnails([{ ...first, estado: 'excluindo' }, second]).p, 'second.webp');
  assert.equal(productThumbnails([{ ...first, miniatura: 'replacement.webp' }]).p, 'replacement.webp');
});
