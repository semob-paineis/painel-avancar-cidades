/* ============================================================================
   COMPONENTE / O QUE O INVESTIMENTO ENTREGA — Avançar Cidades
   ----------------------------------------------------------------------------
   O programa não tem quantitativos registrados na base; por decisão da SEMOB
   (15/12/2026) a entrega é medida pelo VALOR, em três leituras alternáveis:

       valor        Por tipologia — classificação exclusiva, soma 100%.
                    Clicar numa linha filtra o painel pela tipologia.
       faixa        Por porte — faixa de investimento pelo apoio.
                    Clicar numa linha filtra o painel pelo porte.
       componentes  Por componente — escopos citados (pavimentação, drenagem,
                    calçadas...). NÃO aditivo: uma proposta conta em todos os
                    componentes que cita. Clicar abre a lista das propostas.

   Ícones: SVG embutidos (sem fonte externa), na cor da linha via currentColor.
   ========================================================================== */

window.PG = window.PG || {};

(function (PG) {
  'use strict';

  var F = PG.Formato, Util = PG.Util, Paleta = PG.Paleta, Dica = PG.Dica;

  var METRICAS = {
    valor: {
      rotulo: 'Investimento',
      obter: function (linha) { return linha.valor; },
      formatar: function (v) { return F.numeroCurto(v); },
      sufixo: ''
    }
  };


  /* ======================================================================
     1.1 ÍCONES POR MODO
     ----------------------------------------------------------------------
     Todos no mesmo estilo de linha (stroke, 24x24, cantos arredondados) para
     ficarem visualmente coerentes entre si. stroke="currentColor" faz o
     ícone herdar a cor definida no elemento pai (via CSS color).

     Para incluir um modo novo: acrescente um item no array TESTES abaixo,
     com uma palavra-chave (sem acento, minúscula) e o SVG correspondente.
     O primeiro teste que bater na string do modo "vence" — não precisa
     bater o nome inteiro, só conter a palavra-chave.
     ====================================================================== */

  var ICONE_PADRAO =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/></svg>';

  var ICONES = {
    metro:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M6 21c-1.6 0-2.7-4-2.7-9s1.1-9 2.7-9h12c1.6 0 2.7 4 2.7 9s-1.1 9-2.7 9"/>' +
      '<rect x="8" y="5" width="8" height="7" rx="1"/>' +
      '<circle cx="9" cy="17" r="1.2"/><circle cx="15" cy="17" r="1.2"/>' +
      '<line x1="11.3" y1="17" x2="12.7" y2="17"/></svg>',

    aeromovel:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M3 8h14a3 3 0 0 1 0 6H3"/>' +
      '<line x1="3" y1="8" x2="3" y2="14"/>' +
      '<line x1="6" y1="17" x2="6" y2="21"/><line x1="4" y1="21" x2="8" y2="21"/>' +
      '<line x1="16" y1="17" x2="16" y2="21"/><line x1="14" y1="21" x2="18" y2="21"/></svg>',

    ciclovia:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/>' +
      '<path d="M6 17l4-8h4l4 8"/><path d="M10 9h4"/><circle cx="14" cy="9" r="1"/></svg>',

    brt:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3" y="7" width="18" height="10" rx="2"/>' +
      '<line x1="3" y1="12" x2="21" y2="12"/>' +
      '<circle cx="7" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg>',

    corredor:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 20L9 4"/><path d="M20 20L15 4"/>' +
      '<line x1="12" y1="3" x2="12" y2="7"/>' +
      '<line x1="12" y1="10" x2="12" y2="14"/>' +
      '<line x1="12" y1="17" x2="12" y2="21"/></svg>',

    trilho:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="4" y="6" width="16" height="10" rx="2"/>' +
      '<line x1="4" y1="11" x2="20" y2="11"/>' +
      '<circle cx="8" cy="19" r="1.3"/><circle cx="16" cy="19" r="1.3"/>' +
      '<line x1="9" y1="6" x2="9" y2="3"/><line x1="15" y1="6" x2="15" y2="3"/></svg>',

    terminal:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 21V9l8-5 8 5v12"/><line x1="4" y1="21" x2="20" y2="21"/>' +
      '<rect x="10" y="14" width="4" height="7"/></svg>',

    sistema:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="7" y="7" width="10" height="10" rx="1"/>' +
      '<line x1="9" y1="3" x2="9" y2="7"/><line x1="15" y1="3" x2="15" y2="7"/>' +
      '<line x1="9" y1="17" x2="9" y2="21"/><line x1="15" y1="17" x2="15" y2="21"/>' +
      '<line x1="3" y1="9" x2="7" y2="9"/><line x1="3" y1="15" x2="7" y2="15"/>' +
      '<line x1="17" y1="9" x2="21" y2="9"/><line x1="17" y1="15" x2="21" y2="15"/></svg>',

    plano:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="5" y="4" width="14" height="17" rx="2"/>' +
      '<rect x="9" y="2" width="6" height="4" rx="1"/>' +
      '<line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="16" y2="14"/>' +
      '<line x1="8" y1="18" x2="13" y2="18"/></svg>',

    estudo:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h9"/>' +
      '<path d="M13 3l4 4v3"/>' +
      '<line x1="7" y1="9" x2="12" y2="9"/><line x1="7" y1="13" x2="10" y2="13"/>' +
      '<circle cx="16.5" cy="16.5" r="3"/><line x1="18.7" y1="18.7" x2="21" y2="21"/></svg>',

    oae:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2 15h20"/><path d="M4 15v-2a8 8 0 0 1 16 0v2"/>' +
      '<line x1="6" y1="15" x2="6" y2="20"/><line x1="12" y1="15" x2="12" y2="20"/>' +
      '<line x1="18" y1="15" x2="18" y2="20"/></svg>'
  };

  // Ordem importa: o primeiro teste que bater na string normalizada vence.
  var TESTES = [
    // Avançar Cidades (tipologias e componentes) — mais específicos primeiro.
    ['estudos e planos', ICONES.plano],
    ['estudos, projetos', ICONES.estudo],
    ['mobilidade ativa', ICONES.ciclovia],
    ['transporte publico', ICONES.brt],
    ['estrutura', ICONES.oae],
    ['qualificacao viaria', ICONES.corredor],
    ['paviment', ICONES.corredor],
    ['drenagem', ICONES.sistema],
    ['sinaliza', ICONES.sistema],
    ['ilumina', ICONES.sistema],
    ['calcada', ICONES.ciclovia],
    ['metro', ICONES.metro],
    ['aeromovel', ICONES.aeromovel],
    ['ciclovia', ICONES.ciclovia],
    ['ativa', ICONES.ciclovia],
    ['bicicl', ICONES.ciclovia],
    ['brt', ICONES.brt],
    ['corredor', ICONES.corredor],
    ['vlt', ICONES.trilho],
    ['tren', ICONES.trilho],
    ['terminal', ICONES.terminal],
    ['viario', ICONES.corredor],
    ['sistema', ICONES.sistema],
    ['plano', ICONES.plano],
    ['estudo', ICONES.estudo],
    ['oae', ICONES.oae],
    ['obra de arte', ICONES.oae]
  ];

  function normalizar(s) {
    return String(s || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  /** Devolve o SVG (string) do ícone correspondente ao nome do modo. */
  function iconeDoModo(nomeModo) {
    var n = normalizar(nomeModo);
    for (var i = 0; i < TESTES.length; i++) {
      if (n.indexOf(TESTES[i][0]) >= 0) return TESTES[i][1];
    }
    return ICONE_PADRAO;
  }



  /* ======================================================================
     2. RENDERIZAÇÃO
     ====================================================================== */

  /** Como identificar a proposta fora do painel. */
  function identificacao(r) {
    if (r.proposta && r.proposta !== 's/n') return r.proposta;
    return 'sem nº';
  }

  function atualizarNotas(resultado, filtros) {
    var nota = document.getElementById('infraNota');
    var aviso = document.getElementById('infraAvisoMigrado');
    if (aviso) { aviso.classList.add('oculto'); aviso.innerHTML = ''; }
    if (!nota) return;
    if (filtros.metricaInfra === 'componentes') {
      var c = resultado.componentes;
      nota.textContent = 'Componentes citados no nome ou na descrição de cada proposta. ' +
        'Uma proposta conta em todos os componentes que cita, por isso as linhas não ' +
        'se somam. ' + (c && c.semDetalhe.propostas
          ? F.inteiro(c.semDetalhe.propostas) + ' proposta(s) do recorte (' +
            F.moedaCurta(c.semDetalhe.valor) + ') não detalham o escopo no nome — ' +
            'em geral, as descritas apenas como "Qualificação Viária".'
          : '');
    } else if (filtros.metricaInfra === 'faixa') {
      nota.textContent = 'Porte das propostas pelo valor do apoio. Clique em uma faixa ' +
        'para filtrar todo o painel por ela (o mesmo que o seletor "Porte" do topo).';
    } else {
      nota.textContent = 'Clique em uma tipologia para filtrar todo o painel por ela. ' +
        'Cada proposta pertence a uma única tipologia e entra com o valor integral, ' +
        'por isso os valores somam o total sem repetição. Classificação feita a ' +
        'partir do escopo de cada proposta, sujeita a validação da SEMOB.';
    }
  }

  var Infraestrutura = {

    renderizar: function (container, resultado, filtros) {
      if (!container) return;
      container.innerHTML = '';
      atualizarNotas(resultado, filtros);

      if (filtros.metricaInfra === 'componentes') {
        renderizarComponentes(container, resultado, filtros);
        return;
      }
      var porFaixa = filtros.metricaInfra === 'faixa';
      var metrica = METRICAS.valor;
      var linhas = (porFaixa ? resultado.faixas : resultado.modos)
        .filter(function (l) { return l.valor > 0; });
      if (!porFaixa) linhas = Util.ordenarPor(linhas, metrica.obter, true);

      if (!linhas.length) {
        container.appendChild(Util.el('div', {
          'class': 'sem-resultado',
          html: '<strong>Nenhum investimento registrado</strong>Ajuste os filtros.'
        }));
        return;
      }
      var maior = Math.max.apply(null, linhas.map(metrica.obter)) || 1;

      container.appendChild(Util.el('div', { 'class': 'infra__cabecalho' }, [
        Util.el('span', { texto: porFaixa ? 'Faixa de investimento' : 'Tipologia' }),
        Util.el('span', { texto: 'Distribuição' }),
        Util.el('span', { texto: 'Investimento' })
      ]));
      linhas.forEach(function (linha) {
        container.appendChild(desenharLinha(linha, maior, metrica, resultado, filtros,
          porFaixa ? 'cenario' : 'modo', porFaixa ? 'Consolidado' : 'todos'));
      });
      animarBarras(container);
    },

    metricas: METRICAS,
    iconeDoModo: iconeDoModo
  };

  function animarBarras(container) {
    requestAnimationFrame(function () {
      Array.prototype.forEach.call(container.querySelectorAll('.infra__barra'),
        function (b) { b.style.width = b.dataset.largura; });
    });
  }

  function desenharLinha(linha, maior, metrica, resultado, filtros, chaveFiltro, valorTodos) {
    var cor = Paleta.modo(linha.chave);
    var largura = Math.max(1.5, (metrica.obter(linha) / maior) * 100);
    var ativo = filtros[chaveFiltro] === linha.chave;

    var el = Util.el('div', {
      'class': 'infra__linha' + (ativo ? ' esta-ativo' : ''),
      role: 'button', tabindex: '0',
      'aria-pressed': ativo ? 'true' : 'false',
      title: 'Filtrar o painel por ' + linha.chave
    }, [
      Util.el('div', { 'class': 'infra__modo' }, [
        Util.el('span', { 'class': 'infra__icone', estilo: { color: cor },
                          html: iconeDoModo(linha.chave), 'aria-hidden': 'true' }),
        Util.el('span', { 'class': 'infra__nome', texto: linha.chave, title: linha.chave })
      ]),
      Util.el('div', { 'class': 'infra__trilho' }, [
        Util.el('div', { 'class': 'infra__barra', 'data-largura': largura.toFixed(1) + '%',
                         estilo: { background: cor } })
      ]),
      Util.el('div', { 'class': 'infra__metrica' }, [
        document.createTextNode(metrica.formatar(metrica.obter(linha))),
        Util.el('span', { texto: ' · ' + F.percentual(linha.participacao, 1) })
      ])
    ]);

    function alternar() {
      PG.Estado.definir(chaveFiltro, ativo ? valorTodos : linha.chave);
    }
    el.addEventListener('click', alternar);
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); alternar(); }
    });
    Dica.ligar(el, function () { return montarDica(linha, resultado, filtros, chaveFiltro); });
    return el;
  }

  function montarDica(linha, resultado, filtros, chaveFiltro) {
    var visao = filtros.visao === 'selecionado' ? 'selecionado' : 'contratado';
    var linhas = [
      ['Propostas', F.inteiro(linha.propostas)],
      ['Municípios', F.inteiro(linha.municipios)],
      ['Investimento ' + visao, F.moeda(linha.valor)],
      ['Participação', F.percentual(linha.participacao, 1)],
      ['Desembolsado', F.moedaCurta(linha.desembolsado)]
    ];
    var campo = chaveFiltro === 'cenario' ? 'faixa' : 'tipologia';
    var ufs = Util.agrupar(
      resultado.universo.filter(function (r) { return (r[campo] || r.modo) === linha.chave; }),
      function (r) { return r.uf; },
      function (acc, r) { acc.valor += PG.Regras.valorDe(r, filtros.visao); },
      function (c) { return { chave: c, valor: 0 }; }
    );
    ufs = Util.ordenarPor(ufs, function (u) { return u.valor; }, true).slice(0, 3);
    var alvo = chaveFiltro === 'cenario' ? 'esta faixa' : 'esta tipologia';
    var nota = (ufs.length ? 'Concentração: ' + ufs.map(function (u) {
      return u.chave + ' ' + F.moedaCurta(u.valor);
    }).join(' · ') + '. ' : '') + 'Clique para filtrar o painel por ' + alvo + '.';
    return { titulo: linha.chave, linhas: linhas, nota: nota };
  }

  /* --- Por componente (não aditivo) --------------------------------------- */

  function renderizarComponentes(container, resultado, filtros) {
    var c = resultado.componentes;
    var itens = c ? c.itens.filter(function (i) { return i.propostas > 0; }) : [];
    if (!itens.length) {
      container.appendChild(Util.el('div', {
        'class': 'sem-resultado',
        html: '<strong>Nenhum componente citado no recorte</strong>Ajuste os filtros.'
      }));
      return;
    }
    container.appendChild(Util.el('div', { 'class': 'infra__cabecalho' }, [
      Util.el('span', { texto: 'Componente' }),
      Util.el('span', { texto: 'Distribuição' }),
      Util.el('span', { texto: 'Propostas · investimento' })
    ]));
    var grupos = [], porGrupo = {};
    itens.forEach(function (i) {
      if (!porGrupo[i.grupo]) { porGrupo[i.grupo] = { nome: i.grupo, itens: [] }; grupos.push(porGrupo[i.grupo]); }
      porGrupo[i.grupo].itens.push(i);
    });
    var maior = Math.max.apply(null, itens.map(function (i) { return i.valor; })) || 1;
    grupos.forEach(function (g, gi) {
      container.appendChild(Util.el('div', { 'class': 'infra__grupo', texto: g.nome }));
      var cor = Paleta.sequencia(gi);
      g.itens.forEach(function (item) {
        container.appendChild(desenharLinhaComponente(item, maior, cor, resultado, filtros, container));
      });
    });
    animarBarras(container);
  }

  function desenharLinhaComponente(item, maior, cor, resultado, filtros, container) {
    var largura = Math.max(1.5, (item.valor / maior) * 100);
    var el = Util.el('div', {
      'class': 'infra__linha infra__linha--abrivel', tabindex: '0',
      role: 'button', 'aria-expanded': 'false',
      title: 'Clique para ver as propostas que citam este componente'
    }, [
      Util.el('div', { 'class': 'infra__modo' }, [
        Util.el('span', { 'class': 'infra__icone', estilo: { color: cor },
                          html: iconeDoModo(item.rotulo), 'aria-hidden': 'true' }),
        Util.el('span', { 'class': 'infra__nome', texto: item.rotulo, title: item.rotulo })
      ]),
      Util.el('div', { 'class': 'infra__trilho' }, [
        Util.el('div', { 'class': 'infra__barra', 'data-largura': largura.toFixed(1) + '%',
                         estilo: { background: cor } })
      ]),
      Util.el('div', { 'class': 'infra__metrica' }, [
        document.createTextNode(F.inteiro(item.propostas)),
        Util.el('span', { texto: ' · ' + F.numeroCurto(item.valor) }),
        Util.el('span', { 'class': 'infra__seta', texto: '▸', 'aria-hidden': 'true' })
      ])
    ]);
    function alternarDetalhe() {
      var aberto = el.getAttribute('aria-expanded') === 'true';
      var seguinte = el.nextSibling;
      if (seguinte && seguinte.classList && seguinte.classList.contains('infra__detalhe')) {
        container.removeChild(seguinte);
      }
      el.setAttribute('aria-expanded', aberto ? 'false' : 'true');
      el.classList.toggle('esta-aberto', !aberto);
      if (!aberto) container.insertBefore(montarDetalheComponente(item, filtros, cor), el.nextSibling);
    }
    el.addEventListener('click', alternarDetalhe);
    el.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); alternarDetalhe(); }
    });
    Dica.ligar(el, function () {
      return {
        titulo: item.rotulo,
        linhas: [
          ['Propostas que citam', F.inteiro(item.propostas) + ' de ' + F.inteiro(resultado.componentes.propostas)],
          ['Investimento dessas propostas', F.moeda(item.valor)],
          ['Desembolsado', F.moedaCurta(item.desembolsado)]
        ],
        nota: 'Valor integral das propostas que citam o componente — o investimento ' +
              'não é repartido entre componentes. Não somar as linhas.'
      };
    });
    return el;
  }

  function montarDetalheComponente(item, filtros, cor) {
    var regs = Util.ordenarPor(item.registros.slice(), function (r) {
      return PG.Regras.valorDe(r, filtros.visao);
    }, true);
    var visao = filtros.visao === 'selecionado' ? 'Apoio' : 'Contratado';
    var caixa = Util.el('div', { 'class': 'infra__detalhe' });
    caixa.appendChild(Util.el('div', {
      'class': 'infra__detalhe__titulo',
      html: '<strong>' + Util.escapar(item.rotulo) + '</strong> — citado em ' +
            F.inteiro(regs.length) + ' proposta' + (regs.length === 1 ? '' : 's')
    }));
    var tabela = Util.el('table', { 'class': 'tabela tabela--compacta' });
    tabela.appendChild(Util.el('thead', {}, [Util.el('tr', {}, [
      Util.el('th', { texto: 'Empreendimento' }),
      Util.el('th', { texto: 'UF / Município' }),
      Util.el('th', { texto: 'Proposta' }),
      Util.el('th', { texto: 'Situação' }),
      Util.el('th', { 'class': 'n', texto: visao })
    ])]));
    tabela.appendChild(Util.el('tbody', {}, regs.map(function (r) {
      return Util.el('tr', {}, [
        Util.el('td', {}, [Util.el('span', { 'class': 'celula-longa',
          texto: r.empreendimento || '—', title: r.empreendimento || '' })]),
        Util.el('td', { texto: (r.uf || '—') + ' · ' + (r.municipio || '—') }),
        Util.el('td', { texto: identificacao(r) }),
        Util.el('td', { texto: r.situacao || '—' }),
        Util.el('td', { 'class': 'n', texto: F.moedaCurta(PG.Regras.valorDe(r, filtros.visao)) })
      ]);
    })));
    tabela.appendChild(Util.el('tfoot', {}, [Util.el('tr', {}, [
      Util.el('td', { colspan: '4', texto: 'Total' }),
      Util.el('td', { 'class': 'n', texto: F.moedaCurta(item.valor) })
    ])]));
    caixa.appendChild(Util.el('div', { 'class': 'tabela-envolucro' }, [tabela]));
    caixa.appendChild(Util.el('p', { 'class': 'infra__detalhe__nota',
      texto: 'Componentes marcados na aba Classificação da planilha de referência, a ' +
             'partir do nome/descrição do empreendimento.' }));
    caixa.style.borderLeftColor = cor;
    return caixa;
  }

  PG.Infraestrutura = Infraestrutura;

})(window.PG);
