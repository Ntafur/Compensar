'use strict';
/*
 * QA / testing de los ajustes RIPS (botones «NA», «Otros ajustes», «Quitar NA»).
 *
 * Estrategia: en lugar de duplicar la lógica, este test EXTRAE el bloque de
 * funciones puras delimitado por los marcadores TRANSFORMS-START / TRANSFORMS-END
 * dentro de index.html y lo evalúa en un sandbox de Node (módulo `vm`). Así se
 * verifica exactamente el mismo código que corre en el navegador.
 *
 * Ejecutar:  node tests/qa.test.js   (o  npm test)
 * Sin dependencias externas.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');
const FIX = path.join(__dirname, 'fixtures');

// ---------------------------------------------------------------------------
// 1. Cargar las funciones puras desde index.html
// ---------------------------------------------------------------------------
function loadTransformsFromHtml() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const start = html.indexOf('// ===== TRANSFORMS-START');
  let end = html.indexOf('// ===== TRANSFORMS-END');
  if (start === -1 || end === -1) {
    throw new Error('No se encontraron los marcadores TRANSFORMS-START/END en index.html');
  }
  // Extender hasta el final de la línea del marcador END para incluirlo como comentario.
  const eol = html.indexOf('\n', end);
  end = eol === -1 ? html.length : eol;
  // El bloque empieza y termina en comentarios `//`, por lo que es JS válido.
  const code = html.slice(start, end);
  const sandbox = { module: { exports: {} }, Object, Array, console };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'index.html (TRANSFORMS block)' });
  const T = sandbox.module.exports;
  ['transformNotaNA', 'transformOtrosServicios', 'transformQuitarNA',
   'batchNotaNA', 'batchOtrosAjustes', 'batchQuitarNA'].forEach(name => {
    if (typeof T[name] !== 'function') {
      throw new Error(`El bloque TRANSFORMS no exporta la función ${name}`);
    }
  });
  return T;
}

// ---------------------------------------------------------------------------
// 2. Utilidades de test
// ---------------------------------------------------------------------------
function loadFixture(name) {
  return JSON.parse(fs.readFileSync(path.join(FIX, name), 'utf8'));
}
function clone(obj) { return structuredClone(obj); }

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log(`  ✗ ${name}\n      ${err.message}`);
  }
}
function group(title) { console.log(`\n${title}`); }

// Helpers de dominio
function allOtrosServicios(raw) {
  const out = [];
  (raw.usuarios || []).forEach(u => {
    const os = u?.servicios?.otrosServicios;
    if (Array.isArray(os)) os.forEach(it => out.push(it));
  });
  return out;
}

const T = loadTransformsFromHtml();

// ===========================================================================
console.log('QA RIPS – ajustes NA / Otros ajustes / Quitar NA');
console.log('Código bajo prueba: index.html (bloque TRANSFORMS)\n');

// ---------------------------------------------------------------------------
group('1) transformNotaNA  (numNota = numFactura, tipoNota = "NA")');
// ---------------------------------------------------------------------------
test('rellena numNota con numFactura y tipoNota con "NA" (ejemplo 11323405)', () => {
  const raw = loadFixture('na_modificado.json');
  assert.strictEqual(raw.numNota, null);
  assert.strictEqual(raw.tipoNota, null);
  const res = T.transformNotaNA(raw);
  assert.strictEqual(res.changed, true, 'debe reportar changed=true');
  assert.strictEqual(raw.numNota, '11323405', 'numNota debe igualar numFactura');
  assert.strictEqual(raw.tipoNota, 'NA', 'tipoNota debe ser la constante "NA"');
  assert.strictEqual(raw.numFactura, '11323405', 'numFactura no debe alterarse');
});

test('es idempotente (segunda aplicación no reporta cambios)', () => {
  const raw = loadFixture('na_modificado.json');
  T.transformNotaNA(raw);
  const res2 = T.transformNotaNA(raw);
  assert.strictEqual(res2.changed, false);
  assert.strictEqual(raw.numNota, '11323405');
  assert.strictEqual(raw.tipoNota, 'NA');
});

test('coincide con el archivo "corregido" de referencia (oracle 11339006)', () => {
  const raw = loadFixture('11339006_original.json');
  const oracle = loadFixture('11339006_corregido_oracle.json');
  T.transformNotaNA(raw);
  assert.strictEqual(raw.numNota, oracle.numNota, 'numNota debe coincidir con el oracle');
  assert.strictEqual(raw.tipoNota, oracle.tipoNota, 'tipoNota debe coincidir con el oracle');
  assert.strictEqual(raw.numNota, '11339006');
  assert.strictEqual(raw.tipoNota, 'NA');
});

test('sin numFactura: igual fija tipoNota="NA" y no inventa numNota', () => {
  const raw = { tipoNota: null, numNota: null, usuarios: [] };
  const res = T.transformNotaNA(raw);
  assert.strictEqual(res.changed, true);
  assert.strictEqual(raw.tipoNota, 'NA');
  assert.strictEqual(raw.numNota, null, 'sin numFactura numNota permanece null');
});

test('no modifica el resto del documento (usuarios intactos)', () => {
  const raw = loadFixture('11339006_original.json');
  const before = clone(raw.usuarios);
  T.transformNotaNA(raw);
  assert.deepStrictEqual(raw.usuarios, before, 'el nodo usuarios no debe cambiar');
});

// ---------------------------------------------------------------------------
group('2) transformOtrosServicios  (tipoOS ≠ "01" ⇒ nomTecnologiaSalud = null)');
// ---------------------------------------------------------------------------
test('caso mixto: anula solo tipoOS≠01 con nombre presente (4 cambios)', () => {
  const raw = loadFixture('otros_servicios_mix.json');
  const res = T.transformOtrosServicios(raw);
  assert.strictEqual(res.changed, 4, 'deben normalizarse exactamente 4 items');

  const u1 = raw.usuarios[0].servicios.otrosServicios;
  const u2 = raw.usuarios[1].servicios.otrosServicios;
  // tipoOS "01" conserva su nombre
  assert.strictEqual(u1[0].nomTecnologiaSalud, 'CAT.IV DE SEGURIDAD 20G * 1 1/4');
  assert.strictEqual(u1[6].nomTecnologiaSalud, 'INSUMO QUE DEBE CONSERVAR EL NOMBRE');
  // tipoOS "02"/"03"/"05" quedan en null
  assert.strictEqual(u1[1].nomTecnologiaSalud, null, 'tipoOS 02 (JERINGA) → null');
  assert.strictEqual(u1[2].nomTecnologiaSalud, null, 'tipoOS 03 → null');
  assert.strictEqual(u1[3].nomTecnologiaSalud, null, 'tipoOS 05 → null');
  // ya estaba null → sigue null (no se vuelve a contar)
  assert.strictEqual(u1[4].nomTecnologiaSalud, null);
  // tipoOS "07" sin el campo → NO se fabrica el campo
  assert.strictEqual(Object.prototype.hasOwnProperty.call(u1[5], 'nomTecnologiaSalud'), false,
    'no debe agregarse nomTecnologiaSalud a items que no lo tienen');
  // segundo usuario también se procesa
  assert.strictEqual(u2[0].nomTecnologiaSalud, null, 'otrosServicios de todos los usuarios');
});

test('ejemplo literal del enunciado (tipoOS "02", JERINGA → null)', () => {
  const raw = loadFixture('na_modificado.json');
  const res = T.transformOtrosServicios(raw);
  assert.strictEqual(res.changed, 1);
  const os = raw.usuarios[0].servicios.otrosServicios[0];
  assert.strictEqual(os.tipoOS, '02');
  assert.strictEqual(os.nomTecnologiaSalud, null);
  // los demás campos del item se conservan
  assert.strictEqual(os.codTecnologiaSalud, '248013');
  assert.strictEqual(os.cantidadOS, 4);
  assert.strictEqual(os.consecutivo, 263);
});

test('archivo real 11334333: normaliza 39 items (tipoOS 03 y 05)', () => {
  const raw = loadFixture('11334333_rips.json');
  const res = T.transformOtrosServicios(raw);
  assert.strictEqual(res.changed, 39, 'deben normalizarse 39 items en el RIPS real');
  // Invariante: ningún item con tipoOS≠01 conserva nombre; los tipoOS=01 sí.
  allOtrosServicios(raw).forEach(it => {
    if (it.tipoOS !== '01' && Object.prototype.hasOwnProperty.call(it, 'nomTecnologiaSalud')) {
      assert.strictEqual(it.nomTecnologiaSalud, null,
        `tipoOS ${it.tipoOS} debería tener nomTecnologiaSalud null`);
    }
  });
  const conserva = allOtrosServicios(raw).filter(it => it.tipoOS === '01' && it.nomTecnologiaSalud !== null);
  assert.ok(conserva.length > 0, 'los items tipoOS=01 deben conservar su nombre');
});

test('es idempotente (segunda pasada = 0 cambios)', () => {
  const raw = loadFixture('11334333_rips.json');
  T.transformOtrosServicios(raw);
  const res2 = T.transformOtrosServicios(raw);
  assert.strictEqual(res2.changed, 0);
});

test('coincide con el oracle (otrosServicios del corregido 11339006)', () => {
  const raw = loadFixture('11339006_original.json');
  const oracle = loadFixture('11339006_corregido_oracle.json');
  T.transformOtrosServicios(raw);
  const got = raw.usuarios[0].servicios.otrosServicios[0].nomTecnologiaSalud;
  const exp = oracle.usuarios[0].servicios.otrosServicios[0].nomTecnologiaSalud;
  assert.strictEqual(got, null);
  assert.strictEqual(got, exp, 'debe coincidir con el archivo corregido de referencia');
});

test('no altera otros nodos (consultas/procedimientos intactos)', () => {
  const raw = loadFixture('11339006_original.json');
  const before = clone(raw.usuarios[0].servicios.consultas);
  T.transformOtrosServicios(raw);
  assert.deepStrictEqual(raw.usuarios[0].servicios.consultas, before);
});

// ---------------------------------------------------------------------------
group('3) transformQuitarNA  (numNota = null, tipoNota = null)');
// ---------------------------------------------------------------------------
test('revierte numNota/tipoNota a null desde el corregido', () => {
  const raw = loadFixture('11339006_corregido_oracle.json');
  assert.strictEqual(raw.numNota, '11339006');
  assert.strictEqual(raw.tipoNota, 'NA');
  const res = T.transformQuitarNA(raw);
  assert.strictEqual(res.changed, true);
  assert.strictEqual(raw.numNota, null);
  assert.strictEqual(raw.tipoNota, null);
});

test('sobre un archivo que ya está en null no reporta cambios', () => {
  const raw = loadFixture('na_modificado.json');
  const res = T.transformQuitarNA(raw);
  assert.strictEqual(res.changed, false);
  assert.strictEqual(raw.numNota, null);
  assert.strictEqual(raw.tipoNota, null);
});

// ---------------------------------------------------------------------------
group('4) Round-trip NA → Quitar NA');
// ---------------------------------------------------------------------------
test('aplicar NA y luego Quitar NA deja numNota/tipoNota en null', () => {
  const raw = loadFixture('11339006_original.json');
  T.transformNotaNA(raw);
  assert.strictEqual(raw.numNota, '11339006');
  assert.strictEqual(raw.tipoNota, 'NA');
  T.transformQuitarNA(raw);
  assert.strictEqual(raw.numNota, null);
  assert.strictEqual(raw.tipoNota, null);
});

// ---------------------------------------------------------------------------
group('5) Alcance por lotes (igual que los botones de la app)');
// ---------------------------------------------------------------------------
test('batchNotaNA SOLO afecta archivos modificados', () => {
  const files = {
    'mod.json':   { raw: loadFixture('na_modificado.json'),     modified: true },
    'nomod.json': { raw: loadFixture('11339006_sincambios.json'), modified: false },
  };
  const res = T.batchNotaNA(files);
  assert.strictEqual(res.filesChanged, 1);
  assert.strictEqual(res.filesSkipped, 1);
  // el modificado recibió NA
  assert.strictEqual(files['mod.json'].raw.tipoNota, 'NA');
  assert.strictEqual(files['mod.json'].raw.numNota, '11323405');
  // el NO modificado quedó intacto
  assert.strictEqual(files['nomod.json'].raw.tipoNota, null);
  assert.strictEqual(files['nomod.json'].raw.numNota, null);
});

test('batchOtrosAjustes afecta TODOS los archivos y marca modified', () => {
  const files = {
    'a.json': { raw: loadFixture('otros_servicios_mix.json'),  modified: false },
    'b.json': { raw: loadFixture('11334333_rips.json'),        modified: false },
  };
  const res = T.batchOtrosAjustes(files);
  assert.strictEqual(res.totalChanged, 4 + 39);
  assert.strictEqual(res.filesChanged, 2);
  // Array.from re-materializa en el realm del test (changedKeys nace dentro del vm).
  assert.deepStrictEqual(Array.from(res.changedKeys).sort(), ['a.json', 'b.json']);
  assert.strictEqual(files['a.json'].modified, true, 'debe marcar modified=true');
  assert.strictEqual(files['b.json'].modified, true);
});

test('batchQuitarNA afecta TODOS los archivos (sin importar estado)', () => {
  const files = {
    'corregido.json': { raw: loadFixture('11339006_corregido_oracle.json'), modified: false },
    'limpio.json':    { raw: loadFixture('na_modificado.json'),             modified: false },
  };
  const res = T.batchQuitarNA(files);
  // solo el corregido tenía NA → 1 archivo cambia y queda marcado
  assert.strictEqual(res.filesChanged, 1);
  assert.strictEqual(files['corregido.json'].raw.numNota, null);
  assert.strictEqual(files['corregido.json'].raw.tipoNota, null);
  assert.strictEqual(files['corregido.json'].modified, true);
  // el limpio ya estaba en null → no se reporta como cambiado
  assert.strictEqual(files['limpio.json'].modified, false);
});

test('batch* ignoran entradas sin raw sin lanzar error', () => {
  const files = { 'x.json': { modified: true }, 'y.json': null };
  assert.doesNotThrow(() => T.batchNotaNA(files));
  assert.doesNotThrow(() => T.batchOtrosAjustes(files));
  assert.doesNotThrow(() => T.batchQuitarNA(files));
});

// ---------------------------------------------------------------------------
group('6) Combinado NA + Otros ajustes vs. oracle (campos controlados)');
// ---------------------------------------------------------------------------
test('original + NA + Otros ajustes reproduce los campos del corregido', () => {
  const raw = loadFixture('11339006_original.json');
  const oracle = loadFixture('11339006_corregido_oracle.json');
  T.transformNotaNA(raw);
  T.transformOtrosServicios(raw);
  assert.strictEqual(raw.numNota, oracle.numNota);
  assert.strictEqual(raw.tipoNota, oracle.tipoNota);
  assert.strictEqual(
    raw.usuarios[0].servicios.otrosServicios[0].nomTecnologiaSalud,
    oracle.usuarios[0].servicios.otrosServicios[0].nomTecnologiaSalud
  );
});

// ---------------------------------------------------------------------------
console.log(`\n${'-'.repeat(60)}`);
console.log(`Resultado: ${passed} pasaron, ${failed} fallaron (${passed + failed} pruebas)`);
if (failed > 0) {
  console.log('\nFALLAS:');
  failures.forEach(f => console.log(`  • ${f.name}: ${f.err.message}`));
  process.exit(1);
}
console.log('Todas las pruebas QA pasaron ✓');
