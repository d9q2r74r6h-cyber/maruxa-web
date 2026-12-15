import assert from 'node:assert/strict';
import test from 'node:test';
import { crecimiento, desplazarMes, limitesMes, resumirCompras, resumirGastos, ventasDelMes } from '../lib/analisis-costos.ts';

test('las ventas solo se comparan cuando hay cobertura completa y no se prorratean informes', () => {
  const informes = [
    { id: '1', fecha_desde: '2026-11-01', fecha_hasta: '2026-11-15', detalle: [{ grupo: 'Pan' as const, total: 100 }] },
    { id: '2', fecha_desde: '2026-11-16', fecha_hasta: '2026-11-30', detalle: [{ grupo: 'Cecinas' as const, total: 50 }] },
  ];
  const noviembre = ventasDelMes(informes, '2026-11');
  assert.equal(noviembre.coberturaCompleta, true);
  assert.deepEqual(noviembre.ventas, { Pan: 100, Cecinas: 50, Pastelería: 0 });
  assert.equal(crecimiento(150, 100, noviembre.coberturaCompleta), 50);
  assert.equal(crecimiento(150, 0, true), null);
  const parcial = ventasDelMes(informes.slice(0, 1), '2026-11');
  assert.equal(parcial.coberturaCompleta, false);
  assert.equal(crecimiento(100, 50, parcial.coberturaCompleta), null);
  const cruza = ventasDelMes([{ id: 'x', fecha_desde: '2026-11-25', fecha_hasta: '2026-12-05', detalle: [{ grupo: 'Pan', total: 500 }] }], '2026-11');
  assert.equal(cruza.ventas.Pan, 0);
  assert.equal(cruza.cruzaMes, true);
  assert.equal(cruza.coberturaCompleta, false);
});

test('los informes superpuestos no se suman dos veces', () => {
  const resultado = ventasDelMes([
    { id: '1', fecha_desde: '2026-12-01', fecha_hasta: '2026-12-20', detalle: [{ grupo: 'Pan', total: 100 }] },
    { id: '2', fecha_desde: '2026-12-15', fecha_hasta: '2026-12-31', detalle: [{ grupo: 'Pan', total: 200 }] },
  ], '2026-12');
  assert.equal(resultado.duplicados, true);
  assert.equal(resultado.coberturaCompleta, false);
  assert.equal(resultado.ventas.Pan, 0);
});

test('las facturas se asignan una sola vez y las pendientes se mantienen separadas', () => {
  const compras = [
    { id: 1, fecha: '2026-12-01', proveedor: 'A', numero_factura: '10', total: 1190 },
    { id: 2, fecha: '2026-12-02', proveedor: 'B', numero_factura: '11', total: 2380 },
  ];
  const resumen = resumirCompras(compras, { '1': 'panaderia' });
  assert.equal(resumen.total, 3570);
  assert.equal(resumen.porCentro.panaderia, 1190);
  assert.equal(resumen.sinAsignar, 2380);
  assert.equal(resumen.pendientes, 1);
});

test('meses y febrero bisiesto respetan el calendario', () => {
  assert.equal(desplazarMes('2026-01', -1), '2025-12');
  assert.equal(limitesMes('2024-02').fin, '2024-02-29');
});

test('los gastos se asignan por caja y línea, y los antiguos quedan pendientes', () => {
  const resumen = resumirGastos([
    { cajaId: '1', id: 'a', monto: 100 },
    { cajaId: '2', id: 'a', monto: 200 },
    { cajaId: '2', monto: 50 },
  ], { '1:a': 'panaderia', '2:a': 'reparto' });
  assert.equal(resumen.porCentro.panaderia, 100);
  assert.equal(resumen.porCentro.reparto, 200);
  assert.equal(resumen.sinAsignar, 50);
});
