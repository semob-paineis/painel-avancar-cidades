/* AUDITORIA (g): usa o assistente como o usuário usa — abre a janela, digita a pergunta,
   clica nos botões — e confere se a TELA do painel mostra os mesmos números que a resposta. */
const { chromium } = require('playwright');
const num = t => { const m = String(t).replace(/\./g, '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
(async () => {
  const painel = process.argv[2];
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  const falhas = []; let verificados = 0;
  p.on('pageerror', e => falhas.push('ERRO JS: ' + e.message));
  await p.goto('file://' + painel + '/index.html');
  await p.waitForSelector('#indicadores .indicador');
  await p.click('#assistenteFab');
  await p.waitForSelector('#assistentePainel:not(.oculto)');
  if (!(await p.$('.assistente__msg--assistente'))) falhas.push('sem mensagem de boas-vindas');

  async function perguntar(q) {
    await p.fill('#assistenteCampo', q);
    await p.press('#assistenteCampo', 'Enter');
    await p.waitForTimeout(80);
    return p.evaluate(() => {
      const msgs = document.querySelectorAll('.assistente__msg--assistente');
      const m = msgs[msgs.length - 1];
      return { texto: m.innerText, botoes: Array.from(m.querySelectorAll('.assistente__acao')).map(x => x.textContent) };
    });
  }
  async function clicar(rotulo) {
    await p.evaluate(r => {
      const msgs = document.querySelectorAll('.assistente__msg--assistente');
      const m = msgs[msgs.length - 1];
      Array.from(m.querySelectorAll('.assistente__acao')).find(x => x.textContent === r).click();
    }, rotulo);
    await p.waitForTimeout(250);
  }
  async function reset() {
    await p.evaluate(() => {
      const seg = (id, v) => { const b = document.querySelector('#' + id + ' button[data-valor="' + v + '"]'); if (b) b.click(); };
      seg('filtroCenario', 'Consolidado'); seg('filtroVisao', 'selecionado');
      document.getElementById('btnLimparFiltros').click();
    });
  }
  const cartoes = () => p.evaluate(() => {
    const o = {};
    document.querySelectorAll('#indicadores .indicador').forEach(c => {
      o[c.dataset.cartao] = { valor: c.querySelector('.indicador__valor').textContent, apoio: c.querySelector('.indicador__apoio').textContent };
    });
    return o;
  });
  const filtrosTela = () => p.evaluate(() => Object.assign({}, PG.Estado.valores));

  // ----- 1) "Aplicar este recorte" ------------------------------------------------
  const casos = [
    ['Quanto foi contratado em SP?', 'valor'], ['Quanto de investimento selecionado no Nordeste?', 'valor'],
    ['Quanto foi para qualificação viária em SP?', 'valor'], ['Quanto foi em 2024?', 'valor'],
    ['Resumo das propostas acima de R$ 100 milhões', 'resumo'], ['Resumo de Santa Catarina', 'resumo'],
    ['Resumo de sistema viário estrutural contratado', 'resumo'],
    ['Quanto foi para mobilidade ativa em MG?', 'valor'], ['Resumo do Centro-Oeste em 2025', 'resumo'],
    ['Quanto de investimento nas propostas de até R$ 10 milhões?', 'valor'], ['Resumo de mobilidade ativa', 'resumo'],
    ['Quanto foi para estudos e planos?', 'valor'], ['Quanto de investimento no Sul?', 'valor'],
    ['Quantas propostas em MS contratadas?', 'contagem'], ['Resumo do Paraná', 'resumo']
  ];
  for (const [q, tipo] of casos) {
    // volta ao estado inicial entre casos
    await reset();
    const r = await perguntar(q);
    const resp = await p.evaluate(q => PG.Assistente.responder(q).fatos, q);
    const rotulo = r.botoes.find(x => /Aplicar este recorte/.test(x));
    if (!rotulo) { falhas.push(`[${q}] sem botão de aplicar (botões: ${r.botoes})`); continue; }
    await clicar(rotulo);
    const tela = await filtrosTela(); const c = await cartoes();
    const esperado = await p.evaluate(() => {
      const res = PG.Dados.calcular(PG.Estado.valores); const F = PG.Formato; return {
        inv: F.moedaCurta(res.totais.valor), prop: F.inteiro(res.totais.propostas) + ' propostas',
        conv: F.razao(res.totaisContratado.valor, res.totaisSelecionado.valor, 1), mun: F.inteiro(res.totais.municipios) };
    });
    const f0 = resp.itens ? resp.itens[0].filtros : resp.filtros;
    for (const k of ['cenario', 'visao', 'ano', 'regiao', 'uf', 'modo'])
      if (tela[k] !== f0[k] && !(k === 'regiao' && f0.uf !== 'todas')) falhas.push(`[${q}] filtro ${k}: tela=${tela[k]} resposta=${f0[k]}`);
    if (c.investimento.valor !== esperado.inv) falhas.push(`[${q}] cartão investimento ${c.investimento.valor} x ${esperado.inv}`);
    if (c.investimento.apoio !== esperado.prop) falhas.push(`[${q}] cartão propostas ${c.investimento.apoio} x ${esperado.prop}`);
    if (c.conversao.valor !== esperado.conv) falhas.push(`[${q}] cartão conversão ${c.conversao.valor} x ${esperado.conv}`);
    // número da resposta == número do cartão
    const base = resp.itens ? resp.itens[0] : resp;
    const valorResp = await p.evaluate(v => PG.Formato.moedaCurta(v), base.valor);
    if (tipo !== 'contagem' && c.investimento.valor !== valorResp) falhas.push(`[${q}] resposta ${valorResp} x cartão ${c.investimento.valor}`);
    if (resp.itens ? resp.itens[0].propostas !== undefined && tipo === 'contagem' && c.investimento.apoio !== `${resp.itens[0].propostas} propostas` : false) falhas.push(`[${q}] contagem diverge do cartão`);
    if (tipo === 'resumo') {
      const desemb = await p.evaluate(v => PG.Formato.moedaCurta(v), resp.desembolsado);
      if (c.desembolso.valor !== desemb) falhas.push(`[${q}] desembolsado ${c.desembolso.valor} x ${desemb}`);
      const contra = await p.evaluate(v => PG.Formato.moedaCurta(v), resp.contrapartida);
      if (c.contrapartida.valor !== contra) falhas.push(`[${q}] contrapartida ${c.contrapartida.valor} x ${contra}`);
      if (num(c.alcance.valor) !== resp.municipios) falhas.push(`[${q}] municípios ${c.alcance.valor} x ${resp.municipios}`);
    }
    verificados++;
  }

  // ----- 2) "Ver as propostas no painel" (componentes) ---------------------------------
  const comp = ['Quantas propostas citam drenagem?', 'Quanto foi para pavimentação?', 'Quantas propostas citam calçadas em MG?',
    'Quantas propostas citam ciclovia?', 'Quantas propostas citam sinalização no Sul?', 'Quanto foi para iluminação?',
    'Quantas propostas citam drenagem contratadas?', 'Quantas propostas citam estudos?'];
  for (const q of comp) {
    await reset();
    const r = await perguntar(q);
    const fatos = await p.evaluate(q => PG.Assistente.responder(q).fatos, q);
    if (fatos.tipo !== 'componente') { falhas.push(`[${q}] veio ${fatos.tipo}`); continue; }
    const bt = r.botoes.find(x => /propostas no painel/.test(x));
    if (!bt) { falhas.push(`[${q}] sem botão "Ver as propostas no painel"`); continue; }
    await clicar(bt);
    const det = await p.evaluate(() => {
      const d = document.querySelector('#infraestrutura .infra__detalhe');
      if (!d) return null;
      return { linhas: d.querySelectorAll('tbody tr').length, total: d.querySelector('tfoot td.n').textContent };
    });
    if (!det) { falhas.push(`[${q}] detalhe não abriu`); continue; }
    const ie = fatos.itens[0].itens[0];
    const totalResp = await p.evaluate(v => PG.Formato.moedaCurta(v), ie.valor);
    if (det.linhas !== ie.propostas) falhas.push(`[${q}] ${det.linhas} propostas na lista x ${ie.propostas} na resposta`);
    if (det.total !== totalResp) falhas.push(`[${q}] total da lista ${det.total} x resposta ${totalResp}`);
    verificados++;
  }

  // ----- 3) "Ver propostas desta seleção" e demais botões ----------------------------
  await reset();
  let r = await perguntar('Quanto já foi desembolsado em SC?');
  await clicar('Ver propostas desta seleção');
  const prop = await p.evaluate(() => {
    const corpo = document.getElementById('propostasSelecaoCorpo');
    const tds = corpo.querySelectorAll('tfoot td');
    return { aberto: !corpo.classList.contains('oculto'), desembolsado: tds.length ? tds[tds.length - 1].textContent.trim() : null };
  });
  if (!prop.aberto) falhas.push('propostas desta seleção não abriu');
  const fatosDes = await p.evaluate(() => PG.Formato.moedaCurta(PG.Assistente.responder('Quanto já foi desembolsado em SC?').fatos.desembolsado));
  if (prop.desembolsado !== fatosDes) falhas.push(`desembolsado em "Propostas desta seleção": ${prop.desembolsado} x resposta ${fatosDes}`);

  for (const [q, botao] of [['O que é desembolso?', 'Ir a “Execução financeira”'], ['Como conferir um número?', 'Ver “Como ler este painel”'], ['Como funciona o filtro?', 'Limpar filtros'], ['O que é o funil?', 'Ir ao funil']]) {
    await perguntar(q); await clicar(botao); verificados++;
  }
  const comoLerAberto = await p.$eval('#comoLerCorpo', e => !e.classList.contains('oculto'));
  if (!comoLerAberto) falhas.push('botão "Ver Como ler este painel" não abriu o bloco');

  // ----- 3b) ranking de propostas x tabela "Propostas desta seleção" -----------------
  // A lista do assistente e a da tela têm de ser a MESMA lista, na mesma ordem.
  for (const [q, filtro] of [['quais as maiores propostas?', null],
                             ['quais as maiores propostas em SP?', { uf: 'SP' }],
                             ['quais as maiores propostas contratadas?', { visao: 'contratado' }],
                             ['quais as maiores propostas de qualificação viária?', { modo: 'Qualificação viária' }]]) {
    await reset();
    r = await perguntar(q);
    const fatos = await p.evaluate(q => PG.Assistente.responder(q).fatos, q);
    const aplicar = r.botoes.find(x => /Aplicar este recorte/.test(x));
    if (aplicar) await clicar(aplicar);
    await p.evaluate(() => {
      const c = document.getElementById('propostasSelecaoCorpo');
      if (c.classList.contains('oculto')) document.getElementById('btnAlternarPropostasSelecao').click();
    });
    await p.waitForTimeout(250);
    const tabela = await p.evaluate(() => {
      const c = document.getElementById('propostasSelecaoCorpo');
      const trs = Array.from(c.querySelectorAll('tbody tr'));
      const cel = tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim());
      // Colunas: ..., Situação, Valor (visão), Desembolsado — o valor é a penúltima.
      return { linhas: trs.length, primeira: trs.length ? cel(trs[0]) : null,
               total: (function () {
                 const tds = c.querySelectorAll('tfoot td');
                 return tds.length > 1 ? tds[tds.length - 2].textContent.trim() : null;
               })() };
    });
    if (filtro) {
      const tela = await filtrosTela();
      for (const k in filtro) if (tela[k] !== filtro[k]) falhas.push(`[${q}] filtro ${k}: ${tela[k]} x ${filtro[k]}`);
    }
    if (fatos.dimensao !== 'proposta') { falhas.push(`[${q}] dimensão ${fatos.dimensao}`); continue; }
    const topo = await p.evaluate(v => PG.Formato.moedaCurta(v), fatos.linhas[0].valor);
    const totalFmt = await p.evaluate(v => PG.Formato.moedaCurta(v), fatos.total);
    if (!tabela.primeira) { falhas.push(`[${q}] tabela vazia`); continue; }
    if (tabela.primeira[tabela.primeira.length - 2] !== topo)
      falhas.push(`[${q}] 1ª linha da tabela ${tabela.primeira[tabela.primeira.length - 2]} x assistente ${topo}`);
    if (tabela.total !== totalFmt) falhas.push(`[${q}] total da tabela ${tabela.total} x assistente ${totalFmt}`);
    const nomeAssistente = fatos.linhas[0].chave.replace(/…$/, '');
    const nomeTabela = tabela.primeira[4] || '';
    if (nomeTabela.indexOf(nomeAssistente.slice(0, 30)) < 0)
      falhas.push(`[${q}] empreendimento da 1ª linha: "${nomeTabela.slice(0, 40)}" x "${nomeAssistente.slice(0, 40)}"`);
    verificados++;
  }

  // ----- 3c) ficha de uma proposta --------------------------------------------------
  for (const [q, uf, proposta] of [['Me fale sobre a proposta 424521211/2021', 'MS', '424521211/2021'],
                                   ['proposta 447720208/2025', 'SP', '447720208/2025'],
                                   ['detalhes do contrato 061530620', 'SC', '425220212/2021']]) {
    await reset();
    r = await perguntar(q);
    const fatos = await p.evaluate(q => PG.Assistente.responder(q).fatos, q);
    if (fatos.tipo !== 'ficha') { falhas.push(`[${q}] veio ${fatos.tipo}`); continue; }
    if (fatos.uf !== uf) falhas.push(`[${q}] UF ${fatos.uf} x ${uf}`);
    const bt = r.botoes.find(x => /Ver no painel/.test(x));
    if (!bt) { falhas.push(`[${q}] sem botão "Ver no painel"`); continue; }
    await clicar(bt);
    const tela = await filtrosTela();
    if (tela.uf !== uf) falhas.push(`[${q}] filtro de UF na tela: ${tela.uf} x ${uf}`);
    const achou = await p.evaluate(pr => {
      const c = document.getElementById('propostasSelecaoCorpo');
      if (c.classList.contains('oculto')) return 'fechado';
      if (!pr) return 'ok';
      return Array.from(c.querySelectorAll('tbody tr')).some(tr => tr.innerText.indexOf(pr) >= 0) ? 'ok' : 'ausente';
    }, proposta);
    if (achou !== 'ok') falhas.push(`[${q}] proposta na tabela: ${achou}`);
    verificados++;
  }

  // ----- 4) acessibilidade/UX da janela ---------------------------------------------
  await p.keyboard.press('Escape');
  const fechado = await p.$eval('#assistentePainel', e => e.classList.contains('oculto'));
  if (!fechado) falhas.push('Esc não fechou o assistente');
  const fabVisivel = await p.$eval('#assistenteFab', e => !e.classList.contains('oculto'));
  if (!fabVisivel) falhas.push('botão flutuante não voltou');

  console.log('conferências de interface:', verificados);
  console.log('falhas:', falhas.length); falhas.slice(0, 40).forEach(f => console.log(' -', f));
  await b.close();
  process.exit(falhas.length ? 1 : 0);
})();
