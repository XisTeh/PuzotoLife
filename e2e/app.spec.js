import { test, expect } from '@playwright/test';

test('navegação de todas as páginas em desktop e celular', async ({ page }, info) => {
  const errors = [];
  const apiFailures = [];
  const cspViolations = [];
  page.on('pageerror', (error) => errors.push(error.stack));
  page.on('console', (message) => { if (message.text().includes('Content Security Policy')) cspViolations.push(message.text()); });
  page.on('response', (response) => { if (response.url().includes('/api/') && response.status() >= 400) apiFailures.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  const pages = ['dashboard', 'lancamentos', 'dr_ranon', 'fechamento_mes', 'historico', 'gastos', 'cartoes', 'contas_pagar', 'pessoas_dividas', 'receitas', 'investimentos', 'rel_geral', 'rel_trabalho', 'rel_financas', 'rel_comparativo', 'configuracoes', 'backup', 'importar_dados', 'diagnostico', 'ajuda'];
  for (const id of pages) {
    if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
    await page.locator(`[data-page="${id}"]`).click();
    await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#pageContent')).not.toContainText('Não foi possível abrir esta página');
    await expect(page.locator('#pageContent')).not.toBeEmpty();
    await page.waitForTimeout(150);
    const tableIntegrity = await page.locator('#pageContent').evaluate((root) => ({
      malformed: [...root.querySelectorAll('table')].flatMap((table, tableIndex) => {
        const headerCount = table.querySelectorAll('thead th').length;
        const body = table.tBodies[0];
        if (!body) return [];
        const rows = [...body.rows];
        if (body.textContent.trim() && rows.length === 0) return [{ tableIndex, reason: 'conteúdo sem linhas' }];
        return rows.flatMap((row, rowIndex) => {
          const isSpanningState = row.cells.length === 1 && row.cells[0].colSpan > 1;
          return !isSpanningState && headerCount > 0 && row.cells.length !== headerCount
            ? [{ tableIndex, rowIndex, headerCount, cellCount: row.cells.length }]
            : [];
        });
      }),
      literalMarkup: (root.textContent.match(/<\/?(?:div|span|table|thead|tbody|tr|td)\b[^>]*>/gi) || []).slice(0, 5),
    }));
    expect(tableIntegrity.malformed, `estrutura das tabelas em ${id}`).toEqual([]);
    expect(tableIntegrity.literalMarkup, `markup aparecendo como texto em ${id}`).toEqual([]);
    const inlineHandlers = await page.locator('[onclick], [onchange], [oninput], [onsubmit], [onkeydown], [onkeyup], [onerror], [onmouseover], [onmouseout]').evaluateAll((elements) => elements.map((element) => ({ tag: element.tagName, id: element.id, code: ['onclick', 'onchange', 'oninput', 'onsubmit', 'onkeydown', 'onkeyup', 'onerror', 'onmouseover', 'onmouseout'].map((name) => element.getAttribute(name)).find(Boolean) })));
    expect(inlineHandlers, `handlers inline em ${id}`).toEqual([]);
    await expect(page.locator('#pageContent [data-inline-handler-blocked]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `overflow em ${id}`).toBe(true);
    expect(await page.locator('#pageContent').evaluate((root) => root.scrollWidth <= root.clientWidth + 1), `conteúdo interno fora do painel em ${id}`).toBe(true);
  }
  expect(errors).toEqual([]);
  expect(apiFailures).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test('todas as páginas cabem entre 320 e 390 px e mantêm leitura vertical', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  const pages = ['dashboard', 'lancamentos', 'dr_ranon', 'fechamento_mes', 'historico', 'gastos', 'cartoes', 'contas_pagar', 'pessoas_dividas', 'receitas', 'investimentos', 'rel_geral', 'rel_trabalho', 'rel_financas', 'rel_comparativo', 'configuracoes', 'backup', 'importar_dados', 'diagnostico', 'ajuda'];

  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 760 });
    for (const id of pages) {
      await page.evaluate((pageId) => window.navigateTo(pageId), id);
      await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
      await page.waitForTimeout(60);
      const layout = await page.locator('#pageContent').evaluate((root) => {
        const boundary = root.getBoundingClientRect();
        const offenders = [...root.querySelectorAll('*')]
          .filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 1 &&
              (rect.left < boundary.left - 1 || rect.right > boundary.right + 1);
          })
          .slice(0, 8)
          .map((element) => ({ tag: element.tagName, id: element.id, className: String(element.className).slice(0, 100), rect: element.getBoundingClientRect().toJSON() }));
        const compressedGridItems = [...root.querySelectorAll('.dashboard-grid > *')]
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return getComputedStyle(element).display !== 'none' && rect.height > 0 && rect.width < 180;
          })
          .map((element) => ({ className: String(element.className), width: element.getBoundingClientRect().width }));
        return {
          pageScrollWidth: root.scrollWidth,
          pageClientWidth: root.clientWidth,
          documentScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          mainScrollTop: document.getElementById('mainContent').scrollTop,
          offenders,
          compressedGridItems,
        };
      });
      expect(layout.offenders, `elementos fora da tela em ${id} a ${width}px`).toEqual([]);
      expect(layout.compressedGridItems, `colunas comprimidas em ${id} a ${width}px`).toEqual([]);
      expect(layout.documentScrollWidth, `documento em ${id} a ${width}px`).toBeLessThanOrEqual(layout.viewportWidth + 1);
      expect(layout.pageScrollWidth, `conteúdo em ${id} a ${width}px`).toBeLessThanOrEqual(layout.pageClientWidth + 1);
      expect(layout.mainScrollTop, `cabeçalho deslocado em ${id} a ${width}px`).toBe(0);
    }
  }
  expect(await page.locator('body').evaluate((body) => getComputedStyle(body).fontFamily)).toMatch(/Segoe UI|Roboto|system-ui/);
});

test('tabelas preservam colunas no desktop e viram cartões legíveis no celular', async ({ page }, info) => {
  if (info.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('/');
  await page.evaluate(() => window.navigateTo('configuracoes'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const table = page.locator('#pageContent table.table').first();
  await expect(table.locator('tbody tr').first()).toBeVisible();
  const structure = await table.evaluate((element) => ({
    ready: element.dataset.responsiveReady,
    headers: element.querySelectorAll('thead th').length,
    rows: [...element.tBodies[0].rows].map((row) => row.cells.length),
    text: element.textContent,
  }));
  expect(structure.ready).toBe('true');
  expect(structure.rows.length).toBeGreaterThan(0);
  expect(structure.rows.every((cellCount) => cellCount === structure.headers)).toBe(true);
  expect(structure.text).not.toContain('<span');

  const firstDataRow = table.locator('tbody tr').first();
  if (info.project.name === 'desktop') {
    await expect(firstDataRow).toHaveCSS('display', 'table-row');
    return;
  }

  await expect(firstDataRow).toHaveCSS('display', 'grid');
  const cells = firstDataRow.locator('td:not([colspan])');
  await expect(cells.first()).toHaveAttribute('data-label', /.+/);
});

test('empréstimo continua listado após o vencimento e recebido entra no mês da quitação', async ({ page }, info) => {
  const atual = new Date();
  const mesAtual = `${atual.getFullYear()}-${String(atual.getMonth() + 1).padStart(2, '0')}`;
  const mesAnteriorData = new Date(atual.getFullYear(), atual.getMonth() - 1, 1);
  const mesAnterior = `${mesAnteriorData.getFullYear()}-${String(mesAnteriorData.getMonth() + 1).padStart(2, '0')}`;
  await page.goto('/');
  await page.evaluate(() => window.navigateTo('pessoas_dividas'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const nome = `Pessoa de teste ${info.project.name}`;
  const recebidoAntes = Number((await page.locator('#metrica-pd-recebi').textContent()).replace(/[^\d,]/g, '').replace(',', '.'));
  await page.locator('#form-pd-nome').fill(nome);
  await page.locator('#form-pd-tipo').selectOption('me_deve');
  await page.locator('#form-pd-valor').fill('47');
  await page.locator('#form-pd-data-emprestimo').fill(`${mesAnterior}-02`);
  await page.locator('#form-pd-data').fill(`${mesAnterior}-10`);
  await page.locator('#form-pd-motivo').fill('Empréstimo de teste');
  await page.locator('#btn-salvar-pd').click();
  const linha = page.locator('#tbody-pessoas-dividas tr').filter({ hasText: nome });
  await expect(linha).toHaveCount(1);
  await expect(linha).toContainText('47,00');
  await expect(page.locator('#metrica-pd-recebi')).toContainText(recebidoAntes.toFixed(2).replace('.', ','));
  page.once('dialog', dialog => dialog.accept());
  await linha.getByRole('button', { name: 'Marcar como Recebido' }).click();
  await expect(page.locator('#metrica-pd-recebi')).toContainText((recebidoAntes + 47).toFixed(2).replace('.', ','));
  await expect(page.locator('#metrica-pd-medeve')).toContainText('0,00');
  await page.locator('#pd-filtro-mes').fill(mesAnterior);
  await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
  await expect(page.locator('#metrica-pd-recebi')).toContainText('0,00');
  await page.locator('#pd-filtro-mes').fill(mesAtual);
  await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
  await expect(page.locator('#metrica-pd-recebi')).toContainText((recebidoAntes + 47).toFixed(2).replace('.', ','));
});

test('sanitização contextual preserva fragmentos de tabela e bloqueia ações injetadas', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => window.navigateTo('configuracoes'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const table = page.locator('#pageContent table.table').first();
  await table.locator('tbody').evaluate((tbody) => {
    tbody.innerHTML = '<tr id="context-row"><td>Seguro</td><td><button onclick="window.alert(1)">Ação</button></td><td>Tipo</td><td>Status</td><td>Ações</td></tr>';
  });
  const injectedRow = table.locator('#context-row');
  await expect(injectedRow.locator('td')).toHaveCount(5);
  await expect(injectedRow.locator('button')).not.toHaveAttribute('onclick');
  await expect(injectedRow.locator('button')).toHaveAttribute('data-inline-handler-blocked', 'true');
});

test('Contas a Pagar ignora resposta concluída depois da troca de página', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  const errors = [];
  let releaseResponse;
  let markStarted;
  const responseReleased = new Promise((resolve) => { releaseResponse = resolve; });
  const requestStarted = new Promise((resolve) => { markStarted = resolve; });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/financas/contas-pagar-painel?*', async (route) => {
    markStarted();
    await responseReleased;
    await route.fulfill({ json: { ok: true, data: { categorias: [], contas: [], resumo: { totalPendente: 0, totalVencido: 0, totalPago: 0, quantidadeContas: 0, proximoVencimento: null, categorias: [] } } } });
  });
  await page.goto('/');
  await page.evaluate(() => { window.navigateTo('contas_pagar'); });
  await requestStarted;
  await page.evaluate(() => { window.navigateTo('gastos'); });
  releaseResponse();
  await expect(page.getByRole('heading', { name: 'Gastos', exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  await expect(page.locator('body')).not.toContainText('Cannot set properties of null');
  expect(errors).toEqual([]);
});

test('Contas a Pagar cancela uma parcela e exclui a série em todos os meses', async ({ page }, info) => {
  const endpoint = '/api/financas/contas-pagar';
  const headers = { 'X-Puzoto-Request': '1' };
  const { data: categorias } = await (await page.request.get('/api/financas/categorias?tipo=gasto')).json();
  const nome = `Recorrência sintética ${info.project.name}`;
  const avulsa = `Conta avulsa ${info.project.name}`;
  const conta = { vencimento: '2031-02-15', valor: 30, categoria_id: categorias[0].id };
  expect((await page.request.post(endpoint, {
    headers, data: { ...conta, nome, recorrente: true, frequencia: 'mensal', quantidade: 3 },
  })).ok()).toBe(true);
  expect((await page.request.post(endpoint, { headers, data: { ...conta, nome: avulsa } })).ok()).toBe(true);

  await page.goto('/');
  await page.evaluate(() => window.navigateTo('contas_pagar'));
  await expect(page.locator('#cp-filtro-categoria option').first()).toHaveText('Todas as Categorias');
  const filtrar = async (mes) => {
    await page.locator('#cp-filtro-mes').fill(mes);
    await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
  };
  const tabela = page.locator('#tbody-contas-pagar');
  const parcela = (numero) => tabela.getByRole('row').filter({ hasText: `${nome} (${numero}/3)` });
  await filtrar('2031-02');
  const excluir = parcela(1).getByRole('button', { name: 'Excluir definitivamente' });
  await expect(excluir).toBeVisible();
  if (info.project.name === 'mobile') {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const alvo = await excluir.boundingBox();
      expect(alvo.width).toBeGreaterThanOrEqual(44);
      expect(alvo.height).toBeGreaterThanOrEqual(44);
      expect(alvo.x + alvo.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }

  page.once('dialog', (dialog) => dialog.dismiss());
  await excluir.click();
  await expect(parcela(1)).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await parcela(1).getByRole('button', { name: 'Cancelar esta parcela' }).click();
  await expect(parcela(1)).toContainText('cancelado');
  await filtrar('2031-03');
  await expect(parcela(2)).toBeVisible();
  await page.locator('#cp-filtro-status').selectOption('cancelado');
  await filtrar('2031-02');
  await expect(parcela(1)).toContainText('cancelado');

  let confirmacao;
  page.once('dialog', async (dialog) => {
    confirmacao = dialog.message();
    await dialog.accept();
  });
  await excluir.click();
  expect(confirmacao).toContain('incluindo as futuras, as pagas e as canceladas');
  await expect(parcela(1)).toHaveCount(0);
  await page.locator('#cp-filtro-status').selectOption('todos');
  await filtrar('2031-02');
  await expect(tabela.getByText(avulsa, { exact: true })).toBeVisible();
  for (const [mes, numero] of [['2031-03', 2], ['2031-04', 3]]) {
    const painel = page.waitForResponse((response) => response.url().includes(`/contas-pagar-painel?mes=${mes}`));
    await filtrar(mes);
    expect((await painel).ok()).toBe(true);
    await expect(parcela(numero)).toHaveCount(0);
  }
});

test('Configurações exclui uma categoria personalizada sem vínculos', async ({ page }, info) => {
  const nome = `Categoria removível ${info.project.name}`;
  const endpoint = '/api/financas/categorias';
  const criada = await page.request.post(endpoint, {
    headers: { 'X-Puzoto-Request': '1' },
    data: { nome, tipo: 'gasto', cor: '#206060', icone: 'tag' },
  });
  expect(criada.ok()).toBe(true);
  await page.goto('/');
  await page.evaluate(() => window.navigateTo('configuracoes'));
  const linha = page.locator('#tbody-cfg-categorias').getByRole('row').filter({ hasText: nome });
  await expect(linha).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await linha.getByRole('button', { name: 'Excluir definitivamente' }).click();
  await expect(linha).toHaveCount(0);
  const { data: categorias } = await (await page.request.get(`${endpoint}?todas=true`)).json();
  expect(categorias.some((categoria) => categoria.nome === nome)).toBe(false);
});

test('Cartões confirma a exclusão definitiva sem desativar ao desistir', async ({ page }, info) => {
  const endpoint = '/api/financas/cartoes';
  const headers = { 'X-Puzoto-Request': '1' };
  const { data: categorias } = await (await page.request.get('/api/financas/categorias?tipo=gasto')).json();
  const nome = `Cartão sintético ${info.project.name}`;
  const criado = await page.request.post(endpoint, { headers, data: { nome, dia_fechamento: 20, dia_vencimento: 10 } });
  expect(criado.ok()).toBe(true);
  const { data: cartao } = await criado.json();
  const compras = `${endpoint}/compras`;
  expect((await page.request.post(compras, { headers, data: {
    cartao_id: cartao.id, descricao: 'Compra sintética', valor_total: 75, categoria_id: categorias[0].id,
    quantidade_parcelas: 3, data_compra: '2031-02-15',
  } })).ok()).toBe(true);

  await page.goto('/');
  await page.evaluate(() => window.navigateTo('cartoes'));
  const card = page.locator('#lista-cartoes-container .metric-card').filter({ hasText: nome });
  const excluir = card.getByRole('button', { name: 'Excluir definitivamente' });
  page.once('dialog', (dialog) => dialog.dismiss());
  await excluir.click();
  await expect(card.getByRole('button', { name: 'Desativar', exact: true })).toBeVisible();

  let confirmacao;
  page.once('dialog', async (dialog) => {
    confirmacao = dialog.message();
    await dialog.accept();
  });
  await excluir.click();
  expect(confirmacao).toContain('Todas as compras, parcelas e faturas');
  await expect(card).toHaveCount(0);
  const { data: restantes } = await (await page.request.get(`${compras}?cartao_id=${cartao.id}`)).json();
  expect(restantes).toEqual([]);
});

test('login apresenta erro, controla senha e não revela o aplicativo', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: { ok: true, mode: 'supabase', authenticated: false } }));
  await page.route('**/api/auth/login', (route) => route.fulfill({ status: 401, json: { ok: false, error: 'Não foi possível entrar com esses dados.' } }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Bom ter você aqui.' })).toBeVisible();
  await page.getByLabel('E-mail', { exact: true }).fill('test@example.com');
  await page.getByLabel('Senha', { exact: true }).fill('invalid-password');
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await expect(page.locator('#authPassword')).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Entrar na minha conta' }).click();
  await expect(page.locator('#authMessage')).toContainText('Não foi possível entrar');
  await expect(page.locator('#app')).toBeHidden();
});
test('CSP restrita preserva ações permitidas e descarta ação injetada', async ({ page }) => {
  let dialogs = 0;
  page.on('dialog', async (dialog) => { dialogs += 1; await dialog.dismiss(); });
  const documentResponse = await page.goto('/');
  expect(documentResponse.headers()['content-security-policy']).toContain("script-src-attr 'none'");
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const refresh = page.waitForResponse((response) => response.url().includes('/api/dashboard') && response.status() === 200);
  await page.getByTitle('Atualizar').click();
  await refresh;
  await page.locator('#pageContent').evaluate((container) => container.insertAdjacentHTML('beforeend', '<button id="injected-action" onclick="window.alert(1)">Teste</button>'));
  await expect(page.locator('#injected-action')).not.toHaveAttribute('onclick');
  await expect(page.locator('#injected-action')).toHaveAttribute('data-inline-handler-blocked', 'true');
  await page.locator('#injected-action').click();
  expect(dialogs).toBe(0);
});
test('sanitização central bloqueia HTML ativo em todos os sinks legados', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    window.__xssMarker = 0;
    const target = document.createElement('section');
    target.id = 'xss-audit-target';
    document.body.append(target);
    target.innerHTML = '<script>window.__xssMarker=1</script><img src=x onerror="window.__xssMarker=2"><svg onload="window.__xssMarker=3"></svg><a href="javascript:window.__xssMarker=4">link</a><iframe srcdoc="<script>parent.__xssMarker=5<\/script>"></iframe>';
    target.insertAdjacentHTML('beforeend', '<button formaction="javascript:window.__xssMarker=6">ação</button>');
  });
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__xssMarker)).toBe(0);
  await expect(page.locator('#xss-audit-target script, #xss-audit-target iframe')).toHaveCount(0);
  await expect(page.locator('#xss-audit-target [onerror], #xss-audit-target [onload], #xss-audit-target [href^="javascript:"], #xss-audit-target [formaction^="javascript:"]')).toHaveCount(0);
});
test('texto ativo vindo da API não executa nos relatórios legados', async ({ page }, info) => {
  await page.addInitScript(() => { window.__apiXssMarker = 0; });
  await page.route('**/api/relatorios/geral?*', (route) => route.fulfill({ json: { ok: true, data: {
    resumo: {
      total_entradas_potenciais: 10, total_saidas_potenciais: 10, trabalho_produzido: 10,
      entradas_recebidas: 10, entradas_previstas: 0, saidas_pagas: 10, saidas_pendentes: 0,
      saldo_real: 0, saldo_previsto: 0, trabalho_recebido: 10, trabalho_a_receber: 0,
    },
    comparativos: { distribuicao_saidas: [], gastos_por_categoria: [], receitas_por_origem: [] },
    rankings: {
      maiores_gastos: [{ descricao: '<button id="api-action-injection" onclick="window.navigateTo(\'backup\')">Despesa</button><img src=x onerror="window.__apiXssMarker=1">', categoria: '<svg onload="window.__apiXssMarker=2"></svg>', data: '2026-09-08', valor: 10 }],
      maiores_receitas: [], proximos_vencimentos: [],
    },
  } } }));
  await page.goto('/');
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="rel_geral"]').click();
  await expect(page.locator('#list-maiores-gastos')).toContainText('Despesa');
  await expect(page.locator('#api-action-injection')).toHaveCount(0);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__apiXssMarker)).toBe(0);
  await expect(page.locator('#pageContent [onerror], #pageContent [onload]')).toHaveCount(0);
});
test('reduced motion e fechamento do menu por teclado', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  if (info.project.name === 'mobile') {
    const toggle = page.getByRole('button', { name: 'Abrir menu', exact: true });
    await toggle.click();
    await expect(page.locator('#closeMenu')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
  }
});
test('lista de meses fechados não corta a última linha no hover ou no celular', async ({ page }, info) => {
  const months = [
    { id: 2, referencia: 'Outubro/2026', fechado_em: '2026-11-02 08:00:00', total_global: 6527, qtd_global: 2342 },
    { id: 1, referencia: 'Setembro/2026', fechado_em: '2026-10-01 08:00:00', total_global: 6905, qtd_global: 2466 },
    { id: 4, referencia: 'Junho/2026', fechado_em: '2026-07-01 08:00:00', total_global: 6801, qtd_global: 2417 },
    { id: 3, referencia: 'Maio/2026', fechado_em: '2026-06-01 08:00:00', total_global: 6096, qtd_global: 2152 },
  ];
  await page.route('**/api/fechamentos/mensais', (route) => route.fulfill({ json: { ok: true, data: months } }));
  await page.goto('/');
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="fechamento_mes"]').click();
  const items = page.locator('.closed-month');
  await expect(items).toHaveCount(4);
  await expect(items.nth(0).locator('.closed-month__date strong')).toHaveText('Outubro/2026');
  await expect(items.nth(1).locator('.closed-month__date strong')).toHaveText('Setembro/2026');
  await expect(items.nth(2).locator('.closed-month__date strong')).toHaveText('Junho/2026');
  await expect(items.nth(3).locator('.closed-month__date strong')).toHaveText('Maio/2026');
  const last = items.last();
  await last.scrollIntoViewIfNeeded();
  if (info.project.name === 'desktop') await last.hover();
  const geometry = await page.locator('.closed-months-list').evaluate((container) => {
    const list = container.getBoundingClientRect();
    const item = container.lastElementChild.getBoundingClientRect();
    return { bottom: item.bottom, listBottom: list.bottom, right: item.right, listRight: list.right, scrollWidth: container.scrollWidth, clientWidth: container.clientWidth };
  });
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.listBottom + 1);
  expect(geometry.right).toBeLessThanOrEqual(geometry.listRight + 1);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
});
test('metadados da PWA permitem instalação sem cachear a API', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#11131f');
  const manifestResponse = await page.request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.background_color).toBe('#111827');
  expect(manifest.icons.every((icon) => icon.purpose === 'any maskable')).toBe(true);
  expect(manifest.icons.map((icon) => icon.src)).toEqual(expect.arrayContaining([
    '/images/puzoto-app-192.png',
    '/images/puzoto-app-512.png',
  ]));
  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(icon.src);
    expect(iconResponse.ok(), `ícone disponível: ${icon.src}`).toBe(true);
    expect(iconResponse.headers()['content-type']).toContain('image/png');
  }
  const iconDimensions = await page.evaluate(async (icons) => Promise.all(icons.map((icon) => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ src: icon.src, size: `${image.naturalWidth}x${image.naturalHeight}` });
    image.onerror = reject;
    image.src = icon.src;
  }))), manifest.icons);
  expect(iconDimensions).toEqual(manifest.icons.map((icon) => ({ src: icon.src, size: icon.sizes })));
  const iconPixels = await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const edge = [...context.getImageData(0, 0, 1, 1).data];
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let white = 0;
    let blue = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const [red, green, blueChannel] = pixels.slice(index, index + 3);
      if (red > 220 && green > 220 && blueChannel > 220) white += 1;
      if (blueChannel > 150 && blueChannel > red * 1.2) blue += 1;
    }
    return { edge, white, blue };
  }, '/images/puzoto-app-512.png');
  expect(iconPixels.edge).toEqual([17, 24, 39, 255]);
  expect(iconPixels.white).toBeGreaterThan(5_000);
  expect(iconPixels.blue).toBeGreaterThan(2_000);
  const workerResponse = await page.request.get('/sw.js');
  expect(workerResponse.ok()).toBe(true);
  const worker = await workerResponse.text();
  expect(worker).toContain("url.pathname.startsWith('/api/')");
  expect(worker).toContain("cache: 'no-store'");
  expect(worker).toContain("caches.match('/offline.html')");
  expect(worker).not.toContain("cache.put('/',");
  expect(worker).not.toContain("['script', 'style'");
  const offlineResponse = await page.request.get('/offline.html');
  expect(offlineResponse.ok()).toBe(true);
  expect(await offlineResponse.text()).toContain('Você está sem conexão.');
});

test('falha de carga não deixa placeholders ou spinners presos', async ({ page }) => {
  await page.route('**/api/dashboard?*', (route) => route.fulfill({ status: 503, json: { ok: false, error: 'indisponível' } }));
  await page.goto('/');
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.page-load-warning')).toBeVisible();
  await expect(page.locator('.page-load-warning')).toContainText('Tentar novamente');
  await expect(page.locator('#pageContent')).not.toContainText('Carregando alertas');
  await expect(page.locator('#pageContent .spin:visible, #pageContent .rotating:visible, #pageContent .spinner:visible')).toHaveCount(0);
});

test('filtros mensais não parecem carregamentos e laudos usam rótulo curto', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.goto('/');
  for (const pageId of ['dashboard', 'rel_geral', 'rel_financas']) {
    await page.evaluate((id) => window.navigateTo(id), pageId);
    await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
    const filter = page.locator('.period-filter');
    await expect(filter).toBeVisible();
    await expect(filter.getByRole('button', { name: 'Atualizar' })).toBeVisible();
    const centers = await filter.locator('.period-filter__field, .period-filter__submit').evaluateAll((elements) => elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top + rect.height / 2;
    }));
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(2);
  }
  await page.evaluate(() => window.navigateTo('dr_ranon'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText('Registro', { exact: true })).toHaveCount(2);
  await expect(page.locator('#pageContent')).not.toContainText('Registro do Paciente');
});

test('abertura apresenta a identidade Puzoto sem atrasar a sessão', async ({ page }) => {
  let releaseSession;
  const sessionReleased = new Promise((resolve) => { releaseSession = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    await sessionReleased;
    await route.fulfill({ json: { ok: true, mode: 'local', authenticated: true } });
  });
  const navigation = page.goto('/');
  const launch = page.locator('.puzoto-launch');
  await expect(launch).toBeVisible();
  await expect(page.locator('#sessionPanel')).toHaveCSS('background-color', 'rgb(17, 24, 39)');
  await expect(launch.locator('img')).toHaveAttribute('src', '/images/PuzotoLifeBlue.png');
  await expect(launch.locator('.puzoto-launch__mark')).toHaveCSS('animation-name', 'none');
  await expect(launch).toContainText('Puzoto Life');
  releaseSession();
  await navigation;
  await expect(page.locator('#app')).toBeVisible();
  await expect(launch).toBeHidden();
});

test('ações, filtros, resumos e competências mantêm geometria móvel', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/financas/gastos-painel?*', (route) => route.fulfill({ json: { ok: true, data: {
    categorias: [{ id: 1, nome: 'Assinaturas' }],
    gastos: [{ id: 1, data: '2026-09-04', descricao: 'Assinatura teste', categoria_nome: 'Assinaturas', forma_pagamento: 'Pix', valor: 20, status: 'pago', observacao: '' }],
    resumo: { totalPago: 20, totalPendente: 0, qtdLancamentos: 1, mediaPorDia: 20, maiorCategoria: { nome: 'Assinaturas' }, gastosPorCategoria: [] },
  } } }));
  await page.route('**/api/financas/cartoes', (route) => route.fulfill({ json: { ok: true, data: [
    { id: 1, nome: 'Caixa', banco: 'Caixa', cor: '#3b82f6', limite: 1000, ativo: 1 },
    { id: 2, nome: 'Inter', banco: 'Inter', cor: '#f97316', limite: 1000, ativo: 1 },
    { id: 3, nome: 'Mercado Pago', banco: 'Mercado Pago', cor: '#3b82f6', limite: 1000, ativo: 1 },
  ] } }));
  await page.route('**/api/fechamentos/mensais/preview?*', (route) => route.fulfill({ json: { ok: true, data: {
    qtd_global: 5, total_global: 15,
    diagnostico: { qtd: 1, total: 3 }, perfecta: { qtd: 1, total: 3 }, email: { qtd: 1, total: 3 },
    padrao: { qtd: 1, total: 3 }, ranon: { qtd: 1, total: 3 },
  } } }));
  await page.route('**/api/trabalho/analytics?*', (route) => route.fulfill({ json: { ok: true, data: {
    cards: { total_produzido: 15, qtd_total: 5, media_dia: 15, qtd_dias_considerados: 1, total_clinicas_principais: 9, qtd_clinicas_principais: 3, total_padrao: 3, qtd_padrao: 1, total_ranon: 3, qtd_ranon: 1 },
    por_empresa: [{ empresa: 'Diagnóstico', quantidade: 1, total: 3, percentual: 20 }],
    faturamento_diario: [], evolucao_por_empresa: [],
  } } }));
  await page.goto('/');

  await page.evaluate(() => window.navigateTo('gastos'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const actionGroup = page.locator('#gastos-tabela-body td[data-mobile-actions="true"] .table-action-group').first();
  await expect(actionGroup).toBeVisible();
  const actionButtons = actionGroup.locator('button');
  expect(await actionButtons.count()).toBeGreaterThanOrEqual(2);
  const actionTops = await actionButtons.evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
  expect(new Set(actionTops).size).toBe(1);

  await page.evaluate(() => window.navigateTo('dr_ranon'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const toolbar = page.locator('.compact-toolbar');
  await expect(toolbar).toBeVisible();
  const toolbarRows = await toolbar.locator(':scope > *').evaluateAll((elements) => elements.map((element) => Math.round(element.getBoundingClientRect().top)));
  expect(Math.max(...toolbarRows) - Math.min(...toolbarRows)).toBeLessThanOrEqual(1);

  await page.evaluate(() => window.navigateTo('cartoes'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const chips = page.locator('.filter-chips .btn-tab');
  expect(await chips.count()).toBeGreaterThanOrEqual(4);
  const chipRows = await chips.evaluateAll((elements) => elements.slice(0, 4).map((element) => Math.round(element.getBoundingClientRect().top)));
  expect(new Set(chipRows).size).toBe(1);

  await page.evaluate(() => window.navigateTo('rel_comparativo'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.metric-card__icon svg')).toHaveCount(8);
  const monthFields = page.locator('.comparison-filter input[type="month"]');
  await expect(monthFields).toHaveCount(2);
  const fieldsFit = await monthFields.evaluateAll((fields) => fields.every((field) => {
    const fieldRect = field.getBoundingClientRect();
    const parentRect = field.parentElement.getBoundingClientRect();
    return fieldRect.left >= parentRect.left - 1 && fieldRect.right <= parentRect.right + 1;
  }));
  expect(fieldsFit).toBe(true);

  await page.evaluate(() => window.navigateTo('fechamento_mes'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  await page.getByRole('button', { name: 'Carregar prévia' }).click();
  const previewRow = page.locator('.summary-cards-table').first().locator('tbody tr').first();
  await expect(previewRow).toBeVisible();
  await expect(previewRow).toHaveCSS('grid-template-columns', /.+ .+/);

  await page.evaluate(() => window.navigateTo('rel_trabalho'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const reportRow = page.locator('.summary-cards-table tbody tr').first();
  await expect(reportRow).toBeVisible();
  await expect(reportRow).toHaveCSS('grid-template-columns', /.+ .+/);
});

test('quantidade, mensagem e cartões dinâmicos mantêm composição móvel', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/ranon/painel', (route) => route.fulfill({ json: { ok: true, data: { preco: '2.00', mesReferencia: null, historico: [], lote: [{
    id: 1,
    data: '2026-09-03',
    horario: '14:23',
    registro_paciente: '112352',
    quantidade: 1,
    valor_unitario: 2,
    total: 2,
    observacao: 'D.O',
  }] } } }));
  await page.goto('/');

  await page.evaluate(() => window.navigateTo('lancamentos'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const grid = page.locator('#metrics-grid-container');
  const cardRows = await grid.locator('.metric-card-empresa').evaluateAll((cards) => {
    const width = cards[0]?.parentElement?.getBoundingClientRect().width ?? 0;
    return cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return { top: Math.round(rect.top), width: rect.width, containerWidth: width };
    });
  });
  expect(cardRows).toHaveLength(4);
  for (const card of cardRows) {
    expect(card.width).toBeGreaterThan(card.containerWidth * 0.4);
    expect(card.width).toBeLessThan(card.containerWidth * 0.6);
  }
  const messageSpacing = await page.locator('.whatsapp-card__header').evaluate((header) => {
    const title = header.querySelector('h3').getBoundingClientRect();
    const button = header.querySelector('button').getBoundingClientRect();
    return button.top - title.bottom;
  });
  expect(messageSpacing).toBeGreaterThanOrEqual(14);

  await page.evaluate(() => window.navigateTo('dr_ranon'));
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  const quantity = page.locator('#tabela-ranon-body td[data-label="Qtd"]').first();
  await expect(quantity).toBeVisible();
  const alignment = await quantity.evaluate((cell) => ({
    value: getComputedStyle(cell).textAlign,
    label: getComputedStyle(cell, '::before').textAlign,
  }));
  expect(alignment).toEqual({ value: 'left', label: 'left' });
});

test('Cofre ignora uma resposta concluída depois da troca de página', async ({ page }, info) => {
  const errors = [];
  let liberarResposta;
  let marcarInicio;
  const respostaLiberada = new Promise(resolve => { liberarResposta = resolve; });
  const requisicaoIniciada = new Promise(resolve => { marcarInicio = resolve; });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/financas/investimentos-painel?*', async route => {
    marcarInicio();
    await respostaLiberada;
    await route.fulfill({ json: { ok: true, data: { investimentos: [{ id: 1, nome: 'Cofre teste', instituicao: 'Banco teste', saldo_atual: 20, ativo: 1 }], movimentos: [] } } });
  });
  await page.goto('/');
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="investimentos"]').click();
  await requisicaoIniciada;
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="gastos"]').click();
  liberarResposta();
  await expect(page.getByRole('heading', { name: 'Gastos', exact: true })).toBeVisible();
  await page.waitForTimeout(150);
  await expect(page.locator('body')).not.toContainText('Cannot set properties of null');
  expect(errors).toEqual([]);
});

test('ações de Trabalho e Dr. Ranon permanecem alinhadas', async ({ page }, info) => {
  await page.goto('/');
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="configuracoes"]').click();
  const trabalho = page.getByRole('button', { name: 'Salvar Trabalho' });
  const ranon = page.getByRole('button', { name: 'Salvar Dr. Ranon / RX' });
  await expect(trabalho).toBeVisible();
  await expect(ranon).toBeVisible();
  const [caixaTrabalho, caixaRanon] = await Promise.all([trabalho.boundingBox(), ranon.boundingBox()]);
  if (info.project.name === 'desktop') expect(Math.abs(caixaTrabalho.y - caixaRanon.y)).toBeLessThanOrEqual(1);
  expect(caixaTrabalho.width).toBeGreaterThanOrEqual(44);
  expect(caixaRanon.width).toBeGreaterThanOrEqual(44);
});

test('logo usa transparência real e se integra ao fundo da barra lateral', async ({ page }) => {
  await page.goto('/');
  const cantoAlpha = await page.evaluate(async () => {
    const response = await fetch('/images/PuzotoLifeBlue.png');
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, 1, 1).data[3];
  });
  expect(cantoAlpha).toBe(0);
  await expect(page.locator('.sidebar__logo')).toHaveCSS('object-fit', 'contain');
});

test('resumo de Gastos tem hierarquia e usa uma carga autenticada', async ({ page }, info) => {
  let iniciarPainel;
  const liberarPainel = new Promise(resolve => { iniciarPainel = resolve; });
  const requisicoes = [];
  const suspender = async (route) => {
    requisicoes.push(new URL(route.request().url()).pathname);
    await liberarPainel;
    await route.fulfill({ json: { ok: true, data: {
      categorias: [], gastos: [], resumo: {
        totalPago: 261.87, totalPendente: 0, qtdLancamentos: 6, mediaPorDia: 37.41,
        maiorCategoria: { nome: 'Alimentação' }, gastosPorCategoria: []
      }
    } } });
  };
  await page.route('**/api/financas/gastos-painel?*', route => suspender(route));
  await page.goto('/');
  if (info.project.name === 'mobile') await page.getByRole('button', { name: 'Abrir menu', exact: true }).click();
  await page.locator('[data-page="gastos"]').click();
  await expect.poll(() => requisicoes.length).toBe(1);
  iniciarPainel();
  await expect(page.locator('#pageContent')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.expense-summary__tile')).toHaveCount(5);
  await expect(page.locator('.expense-summary svg')).toHaveCount(6);
  await expect(page.locator('#card-total-pago')).toHaveText('R$ 261,87');
  const delays = await page.locator('#pageContent .animate-in').evaluateAll(elements => elements.map(element => getComputedStyle(element).animationDelay));
  expect(delays.every(delay => delay === '0s')).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
