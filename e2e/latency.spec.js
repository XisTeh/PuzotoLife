import { test, expect } from '@playwright/test';

async function navigate(page, id) {
  await page.evaluate(pageId => window.navigateTo(pageId), id);
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
}

test('Lançamentos mantém o valor configurado da empresa entre gravações', async ({ page, request }, info) => {
  const headers = { 'X-Puzoto-Request': '1' };
  const nome = `Empresa teste de preço ${info.project.name}`;
  const preferencia = 'ultima_empresa_selecionada';
  const { data: empresaAnterior } = await (await request.get(`/api/configuracoes/${preferencia}`)).json();
  const criada = await request.post('/api/empresas', {
    headers, data: { nome, tipo: 'laudo', valor_padrao: 3, cor: '#206060' },
  });
  expect(criada.ok()).toBe(true);
  const { empresa } = await criada.json();
  const buscarItens = async () => {
    const { data } = await (await request.get('/api/lote-trabalho')).json();
    return data.filter((item) => item.empresa_id === empresa.id);
  };

  try {
    await page.goto('/');
    await navigate(page, 'configuracoes');
    const cadastro = page.locator('#tbody-cfg-empresas tr').filter({ hasText: nome });
    await cadastro.getByTitle('Editar', { exact: true }).click();
    await page.locator('#modal-emp-valor').fill('4');
    await page.locator('#modal-empresa').getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(cadastro).toContainText('R$ 4,00');

    await navigate(page, 'lancamentos');
    await page.locator('#form-empresa').selectOption({ label: nome });
    const valor = page.locator('#form-valor');
    const total = page.locator('#form-total-preview');
    const botao = page.locator('#form-lancamento button[type="submit"]');
    const tabela = page.locator('#tabela-lote-body');
    for (const observacao of ['Primeiro lançamento de teste', 'Segundo lançamento de teste']) {
      await expect(valor).toHaveValue('4');
      await expect(total).toHaveText('R$ 4,00');
      await page.locator('#form-obs').fill(observacao);
      await botao.click();
      await expect(tabela).toContainText(observacao);
    }
    expect((await buscarItens()).map((item) => item.valor_unitario)).toEqual([4, 4]);

    const linha = tabela.locator('tr').filter({ hasText: 'Segundo lançamento de teste' });
    await linha.getByTitle('Editar', { exact: true }).click();
    await expect(valor).toHaveValue('4');
    await valor.fill('5.50');
    await botao.click();
    await expect(linha).toContainText('R$ 5,50');
    await expect(valor).toHaveValue('4');
    await expect(total).toHaveText('R$ 4,00');
    const editado = (await buscarItens()).find((item) => item.observacao === 'Segundo lançamento de teste');
    expect({ valor: editado.valor_unitario, total: editado.total }).toEqual({ valor: 5.5, total: 5.5 });
  } finally {
    for (const item of await buscarItens()) await request.delete(`/api/lote-trabalho/${item.id}`, { headers });
    await request.delete(`/api/empresas/${empresa.id}`, { headers });
    await request.post('/api/configuracoes', { headers, data: { chave: preferencia, valor: empresaAnterior } });
  }
});

for (const scenario of [
  { page: 'lancamentos', panel: '/api/lote-trabalho/painel', mutation: '/api/lote-trabalho', table: '#tabela-lote-body', field: '#form-obs' },
  { page: 'dr_ranon', panel: '/api/ranon/painel', mutation: '/api/ranon/pendentes', table: '#tabela-ranon-body', field: '#form-obs' },
]) {
  test(`${scenario.page}: carga única, confirmação sem recarga e bloqueio de envio repetido`, async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
    const requests = [];
    page.on('request', request => {
      if (request.url().includes('/api/')) requests.push({ path: new URL(request.url()).pathname, method: request.method() });
    });
    await navigate(page, scenario.page);
    expect(requests).toEqual([{ path: scenario.panel, method: 'GET' }]);
    const label = `Teste de latência ${Date.now()}`;
    await page.locator(scenario.field).fill(label);
    await page.locator('#form-quantidade').fill('3');
    if (scenario.page === 'dr_ranon') await page.locator('#form-registro').fill('987654');
    const metric = page.locator(scenario.page === 'dr_ranon' ? '#metrica-qtd-laudos' : '#metrica-qtd');
    const before = Number(await metric.textContent());
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(`**${scenario.mutation}?painel=true`, async route => {
      await gate;
      await route.continue();
    });
    requests.length = 0;
    await page.locator('#form-lancamento').evaluate(form => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const button = page.locator('#form-lancamento button[type="submit"]');
    await expect(button).toBeDisabled();
    await expect(button).toHaveText('Salvando…');
    await expect(metric).toHaveText(String(before));
    release();
    await expect(page.locator(scenario.table)).toContainText(label);
    await expect(button).toBeEnabled();
    await expect(metric).toHaveText(String(before + 3));
    expect(requests).toEqual([{ path: scenario.mutation, method: 'POST' }]);

    const row = page.locator(`${scenario.table} tr`).filter({ hasText: label });
    await row.getByTitle('Editar', { exact: true }).click();
    await page.locator('#form-quantidade').fill('4');
    requests.length = 0;
    await button.click();
    await expect(metric).toHaveText(String(before + 4));
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('PUT');
    await navigate(page, 'dashboard');
    await navigate(page, scenario.page);
    await expect(page.locator(scenario.table)).toContainText(label);
  });

  test(`${scenario.page}: falha mantém formulário e totais, resposta antiga não altera outra página`, async ({ page }) => {
    await page.goto('/');
    await navigate(page, scenario.page);
    await page.locator('#form-obs').fill('Preservar em falha');
    if (scenario.page === 'dr_ranon') await page.locator('#form-registro').fill('987650');
    const before = await page.locator(scenario.table).textContent();
    await page.route(`**${scenario.mutation}?painel=true`, route => route.fulfill({ status: 500, json: { ok: false, error: 'Falha sintética' } }));
    const button = page.locator('#form-lancamento button[type="submit"]');
    await button.click();
    await expect(page.locator('.toast.error').last()).toBeVisible();
    await expect(button).toBeEnabled();
    await expect(page.locator('#form-obs')).toHaveValue('Preservar em falha');
    await expect(page.locator(scenario.table)).toHaveText(before);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let release;
    let started;
    const gate = new Promise(resolve => { release = resolve; });
    const requestStarted = new Promise(resolve => { started = resolve; });
    await page.route(`**${scenario.panel}`, async route => {
      const response = await route.fetch();
      started();
      await gate;
      await route.fulfill({ response });
    });
    await navigate(page, 'dashboard');
    await page.evaluate(pageId => { window.navigateTo(pageId); }, scenario.page);
    await requestStarted;
    await navigate(page, scenario.page === 'dr_ranon' ? 'lancamentos' : 'dr_ranon');
    release();
    await page.waitForTimeout(150);
    expect(errors).toEqual([]);
    await expect(page.locator('#form-obs')).toHaveValue('');
  });
}

for (const scenario of [
  { page: 'gastos', endpoint: '/api/financas/gastos', button: '#btn-salvar-gasto', description: '#form-gasto-desc', value: '#form-gasto-valor', category: '#form-gasto-categoria', table: '#gastos-tabela-body' },
  { page: 'receitas', endpoint: '/api/financas/receitas', button: '#btn-salvar-rec', description: '#form-rec-desc', value: '#form-rec-valor', category: '#form-rec-categoria', table: '#tbody-receitas' },
]) {
  test(`${scenario.page}: inclusão atualiza dados e resumo com uma única requisição`, async ({ page }) => {
    await page.goto('/');
    await navigate(page, scenario.page);
    const label = `Financeiro sintético ${Date.now()}`;
    await page.locator(scenario.description).fill(label);
    await page.locator(scenario.value).fill('17');
    await page.locator(scenario.category).selectOption({ index: 1 });
    if (scenario.page === 'receitas') {
      await page.locator('#form-rec-origem').fill('Origem sintética');
      await page.locator('#form-rec-data').fill(new Date().toISOString().slice(0, 10));
    }
    const requests = [];
    page.on('request', request => { if (request.url().includes('/api/')) requests.push(request); });
    await page.locator(scenario.button).click();
    await expect(page.locator(scenario.description)).toHaveValue('');
    await expect(page.locator(scenario.table)).toContainText(label);
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url()).pathname).toBe(scenario.endpoint);
    await expect(page.locator('.toast.error')).toHaveCount(0);
  });
}
