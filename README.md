# Editor RIPS COMPENSAR

Aplicación de un solo archivo (`index.html`) para corregir archivos **RIPS JSON**:
edición individual y masiva de `numAutorizacion`, autocompletado de nulos, editor
de fechas, alertas y exportación a `.7z`. Funciona 100 % en el navegador (no
requiere servidor); basta con abrir `index.html`.

## Funcionalidades nuevas

### 1. Selección de archivos para «Descargar todos (7z)»
En el panel **Archivos cargados** cada archivo tiene una **casilla de validación**.
Solo los archivos marcados se incluyen al pulsar **⬇ Descargar todos (7z)**.

- Al cargar un archivo, su casilla queda **marcada** por defecto.
- Dos filtros rápidos sobre el listado:
  - **✓ Seleccionar todos** — marca todos los archivos.
  - **● Modificados** — marca solo los archivos en estado *Modificado* (desmarca el resto).
- Un contador `N/M sel.` indica cuántos archivos están seleccionados.

### 2. Botón «NA» (al lado de «Autocompletar nulls»)
Aplica **solo a los archivos en estado _Modificado_**:

- `numNota` ← valor de `numFactura` (p. ej. `numNota: "11339006"`).
- `tipoNota` ← constante `"NA"`.

Los archivos sin cambios **no** se tocan.

### 3. Botón «Otros ajustes» (al lado de «NA»)
Aplica a **todos los archivos cargados**. Normaliza el nodo `otrosServicios`:
cuando `tipoOS` es **distinto de `"01"`**, deja `nomTecnologiaSalud` en `null`
(solo si el campo existe y no era ya `null`). Los items con `tipoOS: "01"`
conservan su nombre.

### 4. Botón «Quitar NA»
Aplica a **todos los archivos cargados**. Revierte las notas:
`numNota` → `null` y `tipoNota` → `null`.

> Alcance resumido: **NA** = solo modificados · **Otros ajustes** y **Quitar NA** = todos.

## Pruebas (QA)

Las transformaciones de datos viven en un bloque de **funciones puras** dentro de
`index.html` (delimitado por los marcadores `TRANSFORMS-START` / `TRANSFORMS-END`).
El test las **extrae del propio HTML** y las evalúa, de modo que se verifica el
mismo código que corre en el navegador.

```bash
npm test          # o: node tests/qa.test.js
```

Cobertura (19 casos): valores esperados de NA/Otros ajustes/Quitar NA,
idempotencia, alcance por lotes (solo-modificados vs. todos), comparación contra
un archivo "corregido" de referencia, el ejemplo literal `tipoOS:"02"` y el RIPS
real con 146 `otrosServicios` (39 normalizados).

### Fixtures (`tests/fixtures/`)
- `na_modificado.json` — factura `11323405`, para probar NA (`numNota` ← `numFactura`).
- `otros_servicios_mix.json` — mezcla de `tipoOS` 01/02/03/05/07 y casos borde.
- `11339006_original.json` / `11339006_corregido_oracle.json` — entrada y resultado de referencia.
- `11339006_sincambios.json` — archivo no modificado (NA debe ignorarlo).
- `11334333_rips.json` — RIPS real (regresión).
