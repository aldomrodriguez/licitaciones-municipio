import { describe, expect, it } from 'vitest';
import { categoriasNoDisponibles, consecuencias, esSoloPorInvitacion, reglasEtapa, transicionesPosibles, validarTransicion, type DatosValidacion } from './estados';

const futuro = new Date('2099-01-01T13:00:00Z');
const base: DatosValidacion = { tipo: 'publica', estado: 'borrador', fechaApertura: futuro, cantidadAdjudicaciones: 0, cantidadInvitados: 5, cantidadDocumentosAdjudicacion: 0, cantidadOfertantes: null, cantidadDocumentosResultado: 0 };

describe('transiciones', () => {
  it('una pública no puede saltar de borrador a adjudicada', () => {
    expect(validarTransicion(base, 'adjudicada', 'admin', null)).toHaveLength(1);
  });

  it('una privada pasa de borrador directo al resultado, con sus requisitos', () => {
    const d = { ...base, tipo: 'privada' as const };
    expect(validarTransicion(d, 'adjudicada', 'compras', null)).toEqual(['Para adjudicar hay que cargar al menos un adjudicatario con su monto.']);
    expect(validarTransicion({ ...d, cantidadAdjudicaciones: 1 }, 'adjudicada', 'compras', null)).toEqual([]);
    expect(validarTransicion(d, 'desierta', 'compras', null)).toHaveLength(1);
    expect(validarTransicion(d, 'desierta', 'compras', 'No se presentaron ofertas')).toEqual([]);
    expect(reglasEtapa('privada', 'borrador', 'compras')).toMatchObject({ adjudicatarios: true });
    expect(reglasEtapa('privada', 'borrador', 'compras').campos.has('cantidadOfertantes')).toBe(true);
    expect(reglasEtapa('privada', 'borrador', 'compras').categorias).toContain('Decreto de adjudicación');
    expect(reglasEtapa('privada', 'borrador', 'compras').categorias).toContain('Orden de compra / contrato');
    expect(reglasEtapa('privada', 'borrador', 'compras').categorias).toContain('Ampliación');
    expect(categoriasNoDisponibles('concurso', 'borrador', 'compras')).toContain('Orden de compra / contrato');
    expect(categoriasNoDisponibles('privada', 'desierta', 'compras')).toContain('Orden de compra / contrato');
  });

  it('una privada puede abrir el llamado, solo por invitación, y sigue «En trámite»', () => {
    const d = { ...base, tipo: 'privada' as const };
    expect(validarTransicion(d, 'llamado', 'compras', null)).toEqual([]);
    expect(validarTransicion({ ...d, cantidadInvitados: 4 }, 'llamado', 'compras', null)).toHaveLength(1);
    expect(validarTransicion({ ...d, fechaApertura: null }, 'llamado', 'compras', null)).toHaveLength(1);
    expect(consecuencias(d, 'llamado', false).join(' ')).toContain('Solo por invitación');
    expect(consecuencias(base, 'llamado', false).join(' ')).not.toContain('Solo por invitación');
    expect(transicionesPosibles('privada', 'llamado', 'compras').map((t) => t.destino)).toEqual(['tramite', 'desierta', 'anulada']);
    expect(consecuencias({ ...d, estado: 'llamado' }, 'tramite', false).join(' ')).toContain('todavía no llegó');
    expect(reglasEtapa('privada', 'llamado', 'compras')).toMatchObject({ adjudicatarios: false });
    expect(esSoloPorInvitacion('privada', 'llamado')).toBe(true);
    expect(esSoloPorInvitacion('publica', 'llamado')).toBe(false);
    expect(esSoloPorInvitacion('privada', 'adjudicada')).toBe(false);
  });

  it('no se abre el llamado de una privada con datos del resultado cargados', () => {
    const d = { ...base, tipo: 'privada' as const };
    for (const extra of [{ cantidadAdjudicaciones: 1 }, { cantidadOfertantes: 0 }, { cantidadOfertantes: 3 }, { cantidadDocumentosResultado: 1 }]) {
      expect(validarTransicion({ ...d, ...extra }, 'llamado', 'compras', null).join(' ')).toContain('datos posteriores a la apertura');
    }
  });

  it('con una orden de compra cargada solo se cierra adjudicando', () => {
    const d = { ...base, tipo: 'privada' as const, cantidadAdjudicaciones: 1, cantidadDocumentosAdjudicacion: 1 };
    expect(validarTransicion(d, 'adjudicada', 'compras', null)).toEqual([]);
    expect(validarTransicion(d, 'desierta', 'compras', 'No se presentaron ofertas')).toEqual([
      'Hay un decreto de adjudicación, una orden de compra o una ampliación cargados: sin adjudicación no corresponden. Quitalos antes de cerrar.',
    ]);
    expect(validarTransicion({ ...d, estado: 'borrador' }, 'anulada', 'compras', 'Se dejó sin efecto')).toHaveLength(1);
  });

  it('un concurso pasa por «En trámite» antes de adjudicarse', () => {
    const d = { ...base, tipo: 'concurso' as const, cantidadAdjudicaciones: 1 };
    expect(validarTransicion(d, 'adjudicada', 'compras', null)).toHaveLength(1);
    expect(validarTransicion(d, 'tramite', 'compras', null)).toEqual([]);
    expect(validarTransicion({ ...d, estado: 'tramite' }, 'adjudicada', 'compras', null)).toEqual([]);
  });

  it('no se abre un llamado con la fecha de apertura vencida', () => {
    const d = { ...base, fechaApertura: new Date('2020-01-01T13:00:00Z') };
    expect(validarTransicion(d, 'llamado', 'compras', null)).toEqual(['La fecha de apertura ya pasó: corregila antes de abrir el llamado.']);
  });

  it('abrir el llamado exige fecha de apertura', () => {
    expect(validarTransicion({ ...base, fechaApertura: null }, 'llamado', 'compras', null)).toEqual([
      'Para abrir el llamado hay que cargar la fecha de apertura.',
    ]);
  });

  it('adjudicar exige al menos un adjudicatario', () => {
    const d = { ...base, estado: 'evaluacion' as const };
    expect(validarTransicion(d, 'adjudicada', 'compras', null)).toHaveLength(1);
    expect(validarTransicion({ ...d, cantidadAdjudicaciones: 2 }, 'adjudicada', 'compras', null)).toEqual([]);
  });

  it('anular, declarar desierta o fracasada exige motivo', () => {
    const d = { ...base, estado: 'evaluacion' as const };
    expect(validarTransicion(d, 'anulada', 'compras', '')).toHaveLength(1);
    expect(validarTransicion(d, 'fracasada', 'compras', 'ok')).toHaveLength(1);
    expect(validarTransicion(d, 'desierta', 'compras', 'No se presentaron ofertas')).toEqual([]);
  });

  it('los estados finales solo los reabre un admin o un director, con motivo', () => {
    expect(transicionesPosibles('publica', 'adjudicada', 'compras')).toEqual([]);
    expect(transicionesPosibles('publica', 'adjudicada', 'admin')).toEqual([{ destino: 'evaluacion', correccion: true }]);
    expect(transicionesPosibles('publica', 'adjudicada', 'director')).toEqual([{ destino: 'evaluacion', correccion: true }]);
    expect(validarTransicion({ ...base, estado: 'desierta' }, 'evaluacion', 'compras', 'Error de carga')).toHaveLength(1);
    expect(validarTransicion({ ...base, estado: 'desierta' }, 'evaluacion', 'director', 'Error de carga')).toEqual([]);
    const d = { ...base, estado: 'adjudicada' as const };
    expect(validarTransicion(d, 'evaluacion', 'admin', null)).toHaveLength(1);
    expect(validarTransicion(d, 'evaluacion', 'admin', 'Error de carga del adjudicatario')).toEqual([]);
  });

  it('el concurso no tiene llamado abierto', () => {
    const destinos = transicionesPosibles('concurso', 'borrador', 'admin').map((t) => t.destino);
    expect(destinos).not.toContain('llamado');
  });
});

describe('mínimo legal de invitados', () => {
  it('5 en públicas y privadas, 3 en concursos, al salir del borrador', () => {
    expect(validarTransicion({ ...base, cantidadInvitados: 4 }, 'llamado', 'compras', null)).toEqual([
      'Hay que cargar al menos 5 proveedores invitados (mínimo legal para una Licitación Pública). Hay 4.',
    ]);
    expect(validarTransicion(base, 'llamado', 'compras', null)).toEqual([]);
    const privada = { ...base, tipo: 'privada' as const, cantidadAdjudicaciones: 1 };
    expect(validarTransicion({ ...privada, cantidadInvitados: 0 }, 'adjudicada', 'compras', null)).toHaveLength(1);
    const concurso = { ...base, tipo: 'concurso' as const };
    expect(validarTransicion({ ...concurso, cantidadInvitados: 2 }, 'tramite', 'compras', null)).toHaveLength(1);
    expect(validarTransicion({ ...concurso, cantidadInvitados: 3 }, 'tramite', 'compras', null)).toEqual([]);
  });

  it('anular no lo pide, ni los que ya salieron del borrador', () => {
    expect(validarTransicion({ ...base, tipo: 'concurso', cantidadInvitados: 0 }, 'anulada', 'compras', 'Se dejó sin efecto')).toEqual([]);
    const importada = { ...base, tipo: 'privada' as const, estado: 'tramite' as const, cantidadInvitados: 0, cantidadAdjudicaciones: 1 };
    expect(validarTransicion(importada, 'adjudicada', 'compras', null)).toEqual([]);
    const reabierta = { ...base, tipo: 'concurso' as const, estado: 'tramite' as const, cantidadInvitados: 2 };
    expect(validarTransicion(reabierta, 'desierta', 'compras', 'Sin ofertas')).toEqual([]);
  });

  it('una privada no pasa del borrador a «En trámite»: abre el llamado o se publica con el resultado', () => {
    expect(transicionesPosibles('privada', 'borrador', 'compras').map((t) => t.destino)).not.toContain('tramite');
  });
});

describe('qué se puede cargar en cada etapa', () => {
  it('los adjudicatarios solo con las ofertas abiertas', () => {
    expect(reglasEtapa('publica', 'borrador', 'admin').adjudicatarios).toBe(false);
    expect(reglasEtapa('publica', 'llamado', 'admin').adjudicatarios).toBe(false);
    expect(reglasEtapa('publica', 'evaluacion', 'compras').adjudicatarios).toBe(true);
    expect(reglasEtapa('privada', 'tramite', 'compras').adjudicatarios).toBe(true);
    expect(reglasEtapa('publica', 'adjudicada', 'admin').adjudicatarios).toBe(false);
  });

  it('las ofertas recibidas se cargan después de la apertura', () => {
    expect(reglasEtapa('publica', 'llamado', 'compras').campos.has('cantidadOfertantes')).toBe(false);
    expect(reglasEtapa('publica', 'evaluacion', 'compras').campos.has('cantidadOfertantes')).toBe(true);
  });

  it('número y año se bloquean al publicar, salvo para un admin', () => {
    expect(reglasEtapa('publica', 'borrador', 'compras').campos.has('numero')).toBe(true);
    expect(reglasEtapa('publica', 'llamado', 'compras').campos.has('numero')).toBe(false);
    expect(reglasEtapa('publica', 'llamado', 'admin').campos.has('numero')).toBe(true);
    expect(reglasEtapa('publica', 'llamado', 'director').campos.has('numero')).toBe(true);
  });

  it('cerrado solo deja observaciones', () => {
    const campos = [...reglasEtapa('privada', 'adjudicada', 'compras').campos];
    expect(campos).toEqual(['observacionesPublicas']);
  });

  it('los campos respetan la modalidad', () => {
    expect(reglasEtapa('privada', 'borrador', 'compras').camposModalidad.has('valorPliego')).toBe(false);
    expect(reglasEtapa('publica', 'borrador', 'compras').camposModalidad.has('lugarApertura')).toBe(true);
  });

  it('al reabrir una adjudicada avisa que los adjudicatarios dejan de verse', () => {
    const d = { ...base, estado: 'adjudicada' as const, cantidadAdjudicaciones: 2 };
    expect(consecuencias(d, 'evaluacion', true).join(' ')).toContain('el sitio no muestra los adjudicatarios');
    expect(consecuencias({ ...d, cantidadAdjudicaciones: 0 }, 'evaluacion', true).join(' ')).not.toContain('adjudicatarios');
  });

  it('los documentos siguen el orden del procedimiento', () => {
    expect(categoriasNoDisponibles('publica', 'borrador', 'compras')).toContain('Decreto de adjudicación');
    expect(categoriasNoDisponibles('publica', 'borrador', 'compras')).toContain('Acta de apertura');
    expect(reglasEtapa('publica', 'llamado', 'compras').categorias).toContain('Prórroga');
    expect(reglasEtapa('publica', 'evaluacion', 'compras').categorias).toContain('Acta de apertura');
    // Pedido de Compras: el decreto de adjudicación recién con la licitación adjudicada.
    expect(reglasEtapa('publica', 'evaluacion', 'compras').categorias).not.toContain('Decreto de adjudicación');
    expect(reglasEtapa('concurso', 'tramite', 'compras').categorias).not.toContain('Decreto de adjudicación');
    expect(reglasEtapa('publica', 'adjudicada', 'compras').categorias).toContain('Decreto de adjudicación');
    expect(reglasEtapa('publica', 'desierta', 'compras').categorias).not.toContain('Decreto de adjudicación');
    expect(reglasEtapa('publica', 'adjudicada', 'compras').categorias).toContain('Orden de compra / contrato');
    expect(reglasEtapa('publica', 'desierta', 'compras').categorias).not.toContain('Orden de compra / contrato');
    // Lo de etapas anteriores se puede seguir subiendo (publicación a destiempo).
    expect(reglasEtapa('publica', 'adjudicada', 'compras').categorias).toContain('Pliego de bases y condiciones');
  });
});
