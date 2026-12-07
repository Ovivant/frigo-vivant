import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/ticketParser.ts'], bundle: true, write: false, platform: 'node', format: 'esm' });
const { parseTicketText } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('ticket de magasin bio : produits, poids, codes et remise séparés', () => {
  const text = `TICKET DE VENTE
1 POIS CHICHES AU NATUREL * 4.30 (02)
Code : 3493832032726
1 CHAIR DE TOMATES 400G * 2.60 (02)
Code : 3760121212160
1 CAROTTE BOTTE (PIECE) * 2.80 (02)
Code : 4305
Remise de 20% soit 0.70 EUR
1 x (3.50 EUR - 0.70 EUR)
1 BL.OIGNON VRAC JAUNE * 1.50 (02)
Qte : 0.462 kg x 3.25 EUR/kg
Code : 4431
TARE : 0.008 kg
1 BL.COURGE BUTTERNUT * 6.09 (02)
Qte : 1.562 kg x 3.90 EUR/kg
Code : 4077
Nombre de lignes : 5`;
  const items = parseTicketText(text, 'Biocoop');
  assert.equal(items.length, 5);
  assert.deepEqual(items.map((item) => item.name), ['POIS CHICHES AU NATUREL', 'CHAIR DE TOMATES 400G', 'CAROTTE BOTTE (PIECE)', 'OIGNON VRAC JAUNE', 'COURGE BUTTERNUT']);
  assert.equal(items[1].quantity, 1);
  assert.equal(items[1].unit, 'pièce');
  assert.equal(items[3].quantity, 0.462);
  assert.equal(items[3].unit, 'kg');
  assert.equal(items[3].pricePerUnit, 3.25);
  assert.equal(items[2].purchasePrice, 2.8);
  assert.ok(items.every((item) => !/code|tare|remise/i.test(item.name)));
});

test('un poids éloigné ou sans produit lisible ne modifie pas le dernier article reconnu', () => {
  const text = `1 CHAIR DE TOMATES 400G * 2.60 (02)
Code : 3760121212160
LIGNE DE PRODUIT ILLISIBLE
Qte : 0.462 kg x 3.25 EUR/kg
1 CAROTTE BOTTE * 2.80 (02)
Code : 4305
Qte : 1.562 kg x 3.90 EUR/kg`;
  const items = parseTicketText(text);
  assert.equal(items.length, 2);
  assert.equal(items[0].quantity, 1);
  assert.equal(items[0].unit, 'pièce');
  assert.equal(items[1].quantity, 1);
  assert.equal(items[1].unit, 'pièce');
});
