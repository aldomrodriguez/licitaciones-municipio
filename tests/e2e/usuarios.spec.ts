import { expect, test } from './fixtures';
import { ADMIN } from '../../playwright.config';

test('al crear un usuario, la contraseña generada se copia con un botón', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/panel/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Contraseña').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('heading', { name: 'Procedimientos', level: 1 })).toBeVisible();

  await page.goto('/panel/usuarios');
  await page.getByLabel('Nombre y apellido').fill('Persona Copiar');
  await page.getByLabel('Email').fill(`copiar${Date.now()}@ejemplo.org`);
  await page.getByRole('button', { name: 'Crear usuario' }).click();
  const dialogo = page.locator('#dlg-confirmar');
  await dialogo.getByRole('button', { name: 'Crear usuario' }).click();

  // Aviso con la contraseña: solo «Listo», sin «Cancelar».
  await expect(dialogo.getByRole('heading', { name: 'Contraseña generada' })).toBeVisible();
  await expect(dialogo.getByRole('button', { name: 'Cancelar' })).toBeHidden();
  const clave = (await page.locator('#dlg-copiar-texto').textContent())?.trim() ?? '';
  expect(clave.length).toBeGreaterThanOrEqual(10);

  const copiar = dialogo.getByRole('button', { name: 'Copiar' });
  await expect(copiar).toBeFocused();
  await copiar.click();
  await expect(dialogo.getByRole('button', { name: 'Copiada' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(clave);

  await dialogo.getByRole('button', { name: 'Listo' }).click();
  await expect(page.getByText('Usuario creado.')).toBeVisible();
});

test('el admin cambia el rol desde la tabla; el director corrige procedimientos pero no gestiona usuarios', async ({ page, browser }) => {
  const origen = { Origin: 'http://localhost:4600' };
  const email = `director${Date.now()}@municipio.gob.ar`;
  await page.goto('/panel/login');
  await page.getByLabel('Email').fill(ADMIN.email);
  await page.getByLabel('Contraseña').fill(ADMIN.clave);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('heading', { name: 'Procedimientos', level: 1 })).toBeVisible();

  const alta = await page.request.post('/_actions/crearUsuario', { multipart: { nombre: 'Dora Directora', email, rol: 'compras' }, headers: origen });
  expect(alta.ok()).toBe(true);
  const [, clave] = (await alta.json()) as [unknown, string];

  // Tuerca → diálogo de edición → rol en el desplegable propio → confirmación con el cambio.
  await page.goto('/panel/usuarios');
  await page.getByRole('button', { name: 'Editar a Dora Directora' }).click();
  const editar = page.getByRole('dialog', { name: 'Editar usuario' });
  await expect(editar).toBeVisible();
  await expect(editar.locator('select')).toBeHidden();
  await editar.getByRole('combobox', { name: 'Rol' }).click();
  await editar.getByRole('option', { name: 'Director de Compras' }).click();
  await expect(editar.getByText('reabre procedimientos cerrados')).toBeVisible();
  await editar.getByRole('button', { name: 'Guardar rol' }).click();
  const dialogo = page.locator('#dlg-confirmar');
  await expect(dialogo).toContainText('Compras');
  await expect(dialogo).toContainText('Director de Compras');
  await dialogo.locator('#dlg-ok').click();
  await expect(page.getByText('Rol actualizado.')).toBeVisible();
  const fila = page.getByRole('row').filter({ hasText: email });
  await expect(fila.getByRole('cell', { name: 'Director de Compras', exact: true })).toBeVisible();
  await expect(page.getByText('Compras → Director de Compras')).toBeVisible();

  const otro = await browser.newContext();
  const p2 = await otro.newPage();
  await p2.goto('/panel/login');
  await p2.getByLabel('Email').fill(email);
  await p2.getByLabel('Contraseña').fill(clave);
  await p2.getByRole('button', { name: 'Ingresar' }).click();
  await p2.getByLabel('Contraseña provisoria').fill(clave);
  await p2.getByLabel('Contraseña nueva').fill('una-clave-propia-123');
  await p2.getByLabel('Repetila').fill('una-clave-propia-123');
  await p2.getByRole('button', { name: 'Cambiar contraseña' }).click();
  await p2.locator('#dlg-ok').click();
  await expect(p2).toHaveURL(/\/panel$/);

  await expect(p2.getByRole('link', { name: 'Mi cuenta: Dora Directora' })).toContainText('Director de Compras');
  await expect(p2.getByRole('link', { name: 'Usuarios' })).toHaveCount(0);
  await p2.goto('/panel/papelera');
  await expect(p2.getByText('Con tu rol también podés eliminarlo para siempre.')).toBeVisible();
  expect((await p2.request.post('/_actions/cambiarRolUsuario', { multipart: { usuarioId: '1', rol: 'compras' }, headers: origen })).status()).toBe(403);
  expect((await p2.request.post('/_actions/crearUsuario', { multipart: { nombre: 'Otro Usuario', email: `otro${Date.now()}@municipio.gob.ar`, rol: 'admin' }, headers: origen })).status()).toBe(403);
  await p2.goto('/panel/usuarios');
  await expect(p2).toHaveURL(/\/panel$/);
  await otro.close();
});
