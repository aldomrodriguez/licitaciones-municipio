import { expect, test } from './fixtures';
import type { Page } from '@playwright/test';
import { ADMIN, URL_BASE } from '../../playwright.config';

const origen = { Origin: URL_BASE };

async function ingresar(page: Page) {
  await page.goto('/panel/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Contraseña').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('heading', { name: 'Procedimientos', level: 1 })).toBeVisible();
}

/** Las acciones responden serializadas con devalue: `[{"id":1}, 42]`. */
function idDeRespuesta(cuerpo: unknown): number {
  const filas = cuerpo as [{ id: number }, ...number[]];
  return filas[filas[0].id] as number;
}

test('el sitio y el panel mandan la Content-Security-Policy', async ({ page }) => {
  for (const ruta of ['/', '/panel/login']) {
    const res = await page.request.get(ruta);
    expect(res.headers()['content-security-policy']).toContain("script-src 'self'");
  }
});

test('un error no queda en caché y los estilos van en el HTML, para que un deploy no deje el sitio sin diseño', async ({ page }) => {
  for (const ruta of ['/_astro/no-existe.css', '/_astro/no-existe.js', '/no-existe', '/publica/2026/99999']) {
    const res = await page.request.get(ruta);
    expect(res.status(), ruta).toBe(404);
    expect(res.headers()['cache-control'], ruta).toBe('no-store');
  }
  for (const ruta of ['/', '/panel/login']) {
    await page.goto(ruta);
    await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily), ruta).toContain('Geist');
  }
});

test('un objeto con </script> no ejecuta nada en la ficha pública', async ({ page }) => {
  await ingresar(page);
  const anio = new Date().getFullYear();
  const numero = 900 + Math.floor(Math.random() * 99);
  const alta = await page.request.post('/_actions/crearProcedimiento', {
    multipart: { tipo: 'concurso', numero: String(numero), anio: String(anio), objeto: 'Prueba </script><script>window.__inyectado = 1</script> fin' },
    headers: origen,
  });
  expect(alta.ok()).toBe(true);
  const id = idDeRespuesta(await alta.json());
  for (const n of [1, 2, 3]) {
    const inv = await page.request.post('/_actions/agregarInvitado', { multipart: { id: String(id), proveedor: `Invitado ${n}` }, headers: origen });
    expect(inv.ok()).toBe(true);
  }
  const estado = await page.request.post('/_actions/cambiarEstado', { multipart: { id: String(id), destino: 'tramite' }, headers: origen });
  expect(estado.ok()).toBe(true);

  await page.goto(`/concurso/${anio}/${numero}`);
  await expect(page.locator('main')).toContainText('window.__inyectado');
  expect(await page.evaluate(() => (window as Window & { __inyectado?: number }).__inyectado)).toBeUndefined();
});

test('el login se bloquea después de 5 intentos fallidos', async ({ page }) => {
  const email = `nadie${Date.now()}@ejemplo.org`;
  const intentar = () => page.request.post('/panel/login', { form: { email, clave: 'clave-incorrecta' }, headers: origen, maxRedirects: 0 });
  for (let i = 0; i < 5; i++) expect((await intentar()).status()).toBe(401);
  const bloqueado = await intentar();
  expect(bloqueado.status()).toBe(429);
  expect(await bloqueado.text()).toContain('Demasiados intentos fallidos');
});

test('el footer público lleva al panel, que pide ingresar', async ({ page }) => {
  await page.goto('/');
  await page.locator('footer').getByRole('link', { name: 'Ingresar al panel' }).click();
  await expect(page).toHaveURL(/\/panel\/login/);
});

test('si la sesión vence con el panel abierto, la acción dice que hay que volver a ingresar (no un error 500)', async ({ page, context }) => {
  await page.goto('/panel/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Contraseña').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('heading', { name: 'Procedimientos', level: 1 })).toBeVisible();
  await page.goto('/panel/usuarios');
  await page.getByLabel('Nombre y apellido').fill('Sesión Vencida');
  await page.getByLabel('Email').fill(`vencida${Date.now()}@municipio.gob.ar`);

  await context.clearCookies();
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  await page.locator('#dlg-ok').click();
  await expect(page.locator('#dlg-error')).toHaveText('Tu sesión venció. Volvé a ingresar.');

  const r = await page.request.post('/_actions/crearUsuario', { multipart: { nombre: 'X', email: 'x@municipio.gob.ar', rol: 'compras' }, headers: origen });
  expect(r.status()).toBe(401);
  expect(await r.json()).toMatchObject({ type: 'AstroActionError', code: 'UNAUTHORIZED' });
});
