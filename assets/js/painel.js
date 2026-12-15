/* ============================================================================
   PAINEL — orquestração da página principal
   ----------------------------------------------------------------------------
   Ordem de execução:
       tema -> carregar base -> montar filtros -> primeira renderização
                                    ^                    |
                                    +---- Estado.aoMudar +

   Nenhuma regra de cálculo mora aqui: este arquivo liga a base aos
   componentes e cuida das interações da página.
   ========================================================================== */

(function (PG) {
  'use strict';

  var F = PG.Formato, Util = PG.Util, Paleta = PG.Paleta;

  /* ======================================================================
     TEMA
     ====================================================================== */

  var Tema = {
    aplicar: function (tema) {
      document.documentElement.setAttribute('data-tema', tema);
      try { localStorage.setItem('painel-gmc-tema', tema); } catch (e) { /* modo privado */ }
      var botao = document.getElementById('btnTema');
      if (botao) {
        botao.textContent = tema === 'escuro' ? '☀' : '☾';
        botao.setAttribute('aria-label',
          tema === 'escuro' ? 'Mudar para tema claro' : 'Mudar para tema escuro');
      }
      // Os gráficos guardam as cores no momento da criação: precisam nascer de novo.
      PG.Graficos.atualizarTema();
      if (PG.Estado.assinantes.length) PG.Estado.notificar();
    },

    iniciar: function () {
      var salvo = null;
      try { salvo = localStorage.getItem('painel-gmc-tema'); } catch (e) { /* ignora */ }
      var prefereEscuro = window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute(
        'data-tema', salvo || (prefereEscuro ? 'escuro' : 'claro'));

      var botao = document.getElementById('btnTema');
      if (botao) {
        botao.textContent =
          document.documentElement.getAttribute('data-tema') === 'escuro' ? '☀' : '☾';
        botao.addEventListener('click', function () {
          Tema.aplicar(document.documentElement.getAttribute('data-tema') === 'escuro'
            ? 'claro' : 'escuro');
        });
      }
    }
  };


  /* ======================================================================
     FILTROS
     ====================================================================== */

  function montarSegmentado(container, opcoes, chaveEstado) {
    if (!container) return;
    container.innerHTML = '';
    opcoes.forEach(function (op) {
      var ativo = PG.Estado.valores[chaveEstado] === op.valor;
      var botao = Util.el('button', {
        type: 'button',
        'aria-pressed': ativo ? 'true' : 'false',
        'data-valor': op.valor,
        texto: op.rotulo,
        title: op.descricao || op.rotulo
      });
      botao.addEventListener('click', function () {
        PG.Estado.definir(chaveEstado, op.valor);
        Array.prototype.forEach.call(container.querySelectorAll('button'), function (b) {
          b.setAttribute('aria-pressed',
            b.dataset.valor === PG.Estado.valores[chaveEstado] ? 'true' : 'false');
        });
      });
      container.appendChild(botao);
    });
    marcarRolagem(container);
  }

  /* Numa tela estreita as abas segmentadas rolam dentro da própria caixa (ver
     .segmentado no CSS). Sem um indício, quem olha não percebe que há mais
     opções à direita — daí a marca, que o CSS usa para esmaecer a borda. */
  function marcarRolagem(container) {
    if (!container) return;
    var rola = container.scrollWidth > container.clientWidth + 1;
    container.classList.toggle('tem-rolagem', rola);
    if (rola && !container.dataset.ligadoRolagem) {
      container.dataset.ligadoRolagem = '1';
      container.addEventListener('scroll', function () {
        var fim = container.scrollLeft + container.clientWidth >= container.scrollWidth - 2;
        container.classList.toggle('tem-rolagem', !fim);
      });
    }
  }

  function remarcarRolagens() {
    Array.prototype.forEach.call(document.querySelectorAll('.segmentado'), marcarRolagem);
  }

  function montarSelecao(id, opcoes, chaveEstado, rotuloTodos) {
    var campo = document.getElementById(id);
    if (!campo) return;
    campo.innerHTML = '';
    campo.appendChild(Util.el('option', { value: PG.Estado.valores[chaveEstado] === 'todas'
      ? 'todas' : 'todos', texto: rotuloTodos }));
    // O valor "todos"/"todas" é definido pelo estado inicial da chave.
    campo.firstChild.value = (chaveEstado === 'regiao' || chaveEstado === 'uf') ? 'todas' : 'todos';

    opcoes.forEach(function (op) {
      campo.appendChild(Util.el('option', { value: op, texto: op }));
    });
    campo.value = PG.Estado.valores[chaveEstado];
    campo.addEventListener('change', function () {
      PG.Estado.definir(chaveEstado, campo.value);
    });
  }

  // "Estudos e Projetos" é uma categoria, não um modo — mas dados.js agrupa
  // esses registros à parte de qualquer modo (ver porModo em dados.js), e o
  // componente de infraestrutura já os lista como um item próprio. Para o
  // filtro "Tipo de investimento" oferecer a mesma opção, junta-se aqui a
  // categoria à lista de modos, só quando ela de fato existe no escopo.
  var CATEGORIA_ESTUDOS_PROJETOS = 'Estudos e Projetos';

  function modosParaFiltro(opcoes) {
    // Preferência: tipologias do empreendimento (classificação única).
    if (opcoes.tipologias && opcoes.tipologias.length) return opcoes.tipologias.slice();
    var modos = (opcoes.modos || []).slice();
    var temEstudosProjetos = (opcoes.categorias || [])
      .indexOf(CATEGORIA_ESTUDOS_PROJETOS) >= 0;
    if (temEstudosProjetos && modos.indexOf(CATEGORIA_ESTUDOS_PROJETOS) < 0) {
      modos.push(CATEGORIA_ESTUDOS_PROJETOS);
      modos.sort();
    }
    return modos;
  }

  // Filtro de UF: a lista de UFs não vem pronta de meta.opcoes (a planilha
  // não gera essa lista à parte) — é levantada aqui a partir da própria base,
  // do mesmo jeito que modosParaFiltro complementa a lista de modos.
  function ufsParaFiltro() {
    var ufs = Util.unicos(
      (PG.Dados.registros || []).filter(function (r) { return r.noEscopo; }),
      function (r) { return r.uf; }
    );
    return ufs.sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
  }

  // UF → região: geografia fixa do Brasil, não depende da base de dados.
  // Usada só para a cascata do filtro de UF (ver ligarCascataUF): escolher
  // uma UF ajusta a Região automaticamente, e trocar a Região para algo
  // incompatível com a UF já escolhida limpa a UF — assim os dois filtros
  // nunca ficam contradizendo um ao outro.
  var REGIAO_DA_UF = {
    AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
    AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste',
    PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
    DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
    ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
    PR: 'Sul', RS: 'Sul', SC: 'Sul'
  };

  /** Liga a cascata entre os filtros de Região e UF. Roda depois que os dois
   *  já foram montados por montarSelecao (que cuida da parte "normal" de
   *  cada um — preencher opções e aplicar a própria mudança); aqui só o
   *  ajuste cruzado entre os dois. */
  function ligarCascataUF() {
    var campoUF = document.getElementById('filtroUF');
    var campoRegiao = document.getElementById('filtroRegiao');
    if (!campoUF || !campoRegiao) return;

    campoUF.addEventListener('change', function () {
      var regiaoDaUF = REGIAO_DA_UF[campoUF.value];
      if (regiaoDaUF && PG.Estado.valores.regiao !== regiaoDaUF) {
        PG.Estado.definirVarios({ regiao: regiaoDaUF });
        campoRegiao.value = regiaoDaUF;
      }
    });

    campoRegiao.addEventListener('change', function () {
      var uf = PG.Estado.valores.uf;
      if (uf !== 'todas' && REGIAO_DA_UF[uf] !== campoRegiao.value) {
        PG.Estado.definirVarios({ uf: 'todas' });
        campoUF.value = 'todas';
      }
    });
  }

  function montarFiltros(meta) {
    var opcoes = meta.opcoes || {};

    montarSegmentado(document.getElementById('filtroCenario'),
      (opcoes.cenarios || ['Consolidado']).map(function (c) {
        return {
          valor: c, rotulo: c === 'Consolidado' ? 'Todos' : c,
          descricao: c === 'Consolidado'
            ? 'Todas as propostas, de qualquer porte'
            : 'Apenas propostas com apoio na faixa ' + c
        };
      }), 'cenario');

    montarSegmentado(document.getElementById('filtroVisao'), [
      { valor: 'selecionado', rotulo: 'Selecionado',
        descricao: 'Valores selecionados, incluindo o que ainda não foi contratado' },
      { valor: 'contratado', rotulo: 'Contratado',
        descricao: 'Valores efetivamente contratados' }
    ], 'visao');

    montarSelecao('filtroAno', opcoes.anos || [], 'ano', 'Todos os anos');
    montarSelecao('filtroRegiao', opcoes.regioes || [], 'regiao', 'Todas as regiões');
    montarSelecao('filtroUF', ufsParaFiltro(), 'uf', 'Todas as UFs');
    montarSelecao('filtroModo', modosParaFiltro(opcoes), 'modo', 'Todas as tipologias');
    ligarCascataUF();

    var limpar = document.getElementById('btnLimparFiltros');
    if (limpar) {
      limpar.addEventListener('click', function () {
        PG.Estado.limpar();
        sincronizarFiltros();
      });
    }

    montarSegmentado(document.getElementById('metricaInfra'), [
      { valor: 'valor', rotulo: 'Por tipologia',
        descricao: 'Investimento por tipologia (classificação exclusiva, soma 100%)' },
      { valor: 'faixa', rotulo: 'Por porte',
        descricao: 'Investimento por faixa de apoio da proposta' },
      { valor: 'componentes', rotulo: 'Por componente',
        descricao: 'Pavimentação, drenagem, calçadas, mobilidade ativa... (não aditivo)' }
    ], 'metricaInfra');
  }

  /** Reflete o estado nos controles — necessário porque o filtro de modo
      também é acionado pelo componente de infraestrutura. */
  function sincronizarFiltros() {
    [['filtroAno', 'ano'], ['filtroRegiao', 'regiao'], ['filtroUF', 'uf'], ['filtroModo', 'modo']]
      .forEach(function (par) {
        var campo = document.getElementById(par[0]);
        if (campo) campo.value = PG.Estado.valores[par[1]];
      });
    // Os seletores segmentados também podem mudar por fora (o bloco de
    // entregas filtra por porte; o assistente aplica recortes).
    [['filtroCenario', 'cenario'], ['filtroVisao', 'visao'], ['metricaInfra', 'metricaInfra']]
      .forEach(function (par) {
        var caixa = document.getElementById(par[0]);
        if (!caixa) return;
        Array.prototype.forEach.call(caixa.querySelectorAll('button'), function (b) {
          b.setAttribute('aria-pressed', b.dataset.valor === PG.Estado.valores[par[1]] ? 'true' : 'false');
        });
      });
  }


  /* ======================================================================
     RENDERIZAÇÃO
     ====================================================================== */

  function rotuloValor(filtros) {
    return filtros.visao === 'selecionado' ? 'Selecionado' : 'Contratado';
  }

  function renderizar(resultado, filtros) {
    sincronizarFiltros();

    PG.Indicadores.renderizar(
      document.getElementById('indicadores'), resultado, filtros);

    PG.Funil.renderizar(
      document.getElementById('funil'), resultado, filtros);

    PG.Infraestrutura.renderizar(
      document.getElementById('infraestrutura'), resultado, filtros);

    renderizarRegioes(resultado, filtros);
    renderizarAnos(resultado, filtros);
    renderizarMapa(resultado, filtros);
    renderizarPropostasSelecao(resultado, filtros);
    renderizarFinanciamento(resultado, filtros);
    renderizarResumo(resultado, filtros);
    renderizarQualidade(resultado);
    atualizarContadores(resultado, filtros);
  }

  /* ======================================================================
     PROPOSTAS DESTA SELEÇÃO (teste)
     ----------------------------------------------------------------------
     Uma linha por proposta, juntando os modos que ela contém — diferente do
     Radar de Propostas (que lista uma linha por proposta a partir da aba
     "Lista de Projetos", sem campo de modo), esta tabela vem da mesma base
     analítica dos gráficos, então reflete os 6 filtros do topo ao mesmo
     tempo, inclusive Tipo de investimento, que o Radar não tem como filtrar.
     ====================================================================== */

  /** Agrupa o universo filtrado por proposta. "s/n" (sem número) não
   *  identifica uma proposta de verdade — várias propostas diferentes usam
   *  esse mesmo texto — por isso cai num identificador composto para não
   *  misturar propostas distintas numa linha só. */
  function agregarPropostasSelecao(universo, filtros) {
    var grupos = {};
    var ordem = [];

    universo.forEach(function (r) {
      var chave = (r.proposta && r.proposta !== 's/n')
        ? r.proposta
        : [r.uf, r.municipio, r.empreendimento].join('|');

      if (!grupos[chave]) {
        grupos[chave] = {
          chave: chave, proposta: r.proposta, tipo: r.tipo, uf: r.uf,
          municipio: r.municipio, proponente: r.proponente,
          empreendimento: r.empreendimento, tipologia: r.tipologia,
          faixa: r.faixa, componentes: (r.componentes || []).slice(),
          agente: r.agente, linhas: [], situacao: r.situacao, execucao: r.execucao,
          modos: [], km: 0, unidades: 0, valor: 0, apoio: 0, contratado: 0,
          desembolsado: 0, entregas: null
        };
        ordem.push(chave);
      }

      var g = grupos[chave];
      g.linhas.push(r.id);
      if (r.modo && g.modos.indexOf(r.modo) < 0) g.modos.push(r.modo);
      g.valor += PG.Regras.valorDe(r, filtros.visao) || 0;
      g.apoio += r.apoio || 0;
      g.contratado += r.valorContratado || 0;
      g.desembolsado += r.valorLiberado || 0;
    });

    return ordem.map(function (chave) { return grupos[chave]; });
  }

  /** "Pavimentação · Drenagem" — componentes citados no escopo da proposta. */
  function textoComponentesDaProposta(linha) {
    var dic = PG.Dados.meta.componentes || [];
    var nomes = (linha.componentes || []).map(function (c) {
      var d = dic.filter(function (x) { return x.chave === c; })[0];
      return d ? d.rotulo : c;
    });
    return nomes.length ? nomes.join(' · ') : null;
  }

  function dicaPropostaSelecao(linha, filtros) {
    return {
      titulo: F.resumirTexto(linha.empreendimento, 90),
      linhas: [
        ['Proposta', linha.proposta || '—'],
        ['Tipologia', linha.tipologia || '—'],
        ['Porte (apoio)', linha.faixa || '—'],
        ['Componentes citados', textoComponentesDaProposta(linha) || 'não detalhados no nome'],
        ['Situação', (linha.situacao || '—') + (linha.execucao ? ' · ' + linha.execucao : '')],
        ['Apoio', F.moeda(linha.apoio)],
        ['Contratado', F.moeda(linha.contratado)],
        ['Desembolsado', F.moeda(linha.desembolsado)]
      ],
      nota: 'Agente financeiro: ' + (linha.agente || '—') + '. Linha na base: ' +
            linha.linhas.join(', ') + '.'
    };
  }

  function colunasPropostasSelecao(filtros) {
    return [
      { titulo: 'Proposta', obter: function (l) {
          return (l.proposta && l.proposta !== 's/n') ? l.proposta : 'sem nº';
        } },
      { titulo: 'Linha na base', numerica: true,
        obter: function (l) { return l.linhas.join(', '); } },
      { titulo: 'UF', obter: function (l) { return l.uf || '—'; } },
      { titulo: 'Município', obter: function (l) { return l.municipio || '—'; } },
      { titulo: 'Empreendimento', obter: function (l) { return l.empreendimento || '—'; } },
      { titulo: 'Tipologia', obter: function (l) { return l.tipologia || '—'; } },
      { titulo: 'Porte', obter: function (l) { return l.faixa || '—'; } },
      { titulo: 'Componentes',
        obter: function (l) { return textoComponentesDaProposta(l) || '—'; } },
      { titulo: 'Situação', obter: function (l) { return l.situacao || '—'; } },
      { titulo: rotuloValor(filtros), numerica: true,
        obter: function (l) { return F.moedaCurta(l.valor); },
        total: function (ls) {
          return F.moedaCurta(Util.soma(ls, function (l) { return l.valor; }));
        } },
      { titulo: 'Desembolsado', numerica: true,
        obter: function (l) { return F.moedaCurta(l.desembolsado); },
        total: function (ls) {
          return F.moedaCurta(Util.soma(ls, function (l) { return l.desembolsado; }));
        } }
    ];
  }

  function renderizarPropostasSelecao(resultado, filtros) {
    var linhas = Util.ordenarPor(
      agregarPropostasSelecao(resultado.universo, filtros),
      function (l) { return l.valor; }, true
    );

    var contagem = document.getElementById('propostasSelecaoContagem');
    if (contagem) contagem.textContent = F.inteiro(linhas.length);

    // Só desenha de fato se o bloco estiver aberto — evita montar uma
    // tabela grande a cada mudança de filtro enquanto ninguém está vendo.
    var corpo = document.getElementById('propostasSelecaoCorpo');
    if (corpo && !corpo.classList.contains('oculto')) {
      PG.Tabelas.desenhar(corpo, linhas, colunasPropostasSelecao(filtros), {
        dica: function (linha) { return dicaPropostaSelecao(linha, filtros); }
      });
    } else if (corpo) {
      corpo.dataset.pendente = '1';
    }
  }

  /** Bloco "Como ler este painel": explicação das fontes e das regras. */
  function ligarAlternarComoLer() {
    var botao = document.getElementById('btnAlternarComoLer');
    var corpo = document.getElementById('comoLerCorpo');
    var verbo = document.getElementById('comoLerVerbo');
    if (!botao || !corpo) return;
    botao.addEventListener('click', function () {
      var abrindo = corpo.classList.contains('oculto');
      corpo.classList.toggle('oculto', !abrindo);
      botao.setAttribute('aria-expanded', abrindo ? 'true' : 'false');
      if (verbo) verbo.textContent = abrindo ? 'Ocultar' : 'Ver';
    });
  }

  function ligarAlternarPropostasSelecao() {
    var botao = document.getElementById('btnAlternarPropostasSelecao');
    var corpo = document.getElementById('propostasSelecaoCorpo');
    var verbo = document.getElementById('propostasSelecaoVerbo');
    if (!botao || !corpo) return;

    botao.addEventListener('click', function () {
      var abrindo = corpo.classList.contains('oculto');
      corpo.classList.toggle('oculto', !abrindo);
      botao.setAttribute('aria-expanded', abrindo ? 'true' : 'false');
      if (verbo) verbo.textContent = abrindo ? 'Ocultar' : 'Ver';

      // Se alguma mudança de filtro aconteceu enquanto estava fechado, a
      // tabela ainda não foi desenhada — desenha agora, na hora de abrir.
      if (abrindo && corpo.dataset.pendente) {
        renderizarPropostasSelecao(PG.Dados.calcular(PG.Estado.valores), PG.Estado.valores);
        delete corpo.dataset.pendente;
      }
    });
  }

  function atualizarContadores(resultado, filtros) {
    // Rótulos que dependem da visão escolhida.
    Array.prototype.forEach.call(
      document.querySelectorAll('[data-rotulo-visao]'),
      function (el) { el.textContent = rotuloValor(filtros).toLowerCase(); }
    );
  }

  function renderizarRegioes(resultado, filtros) {
    PG.Graficos.barras('graficoRegioes', {
      rotulos: resultado.regioes.map(function (l) { return l.chave; }),
      valores: resultado.regioes.map(function (l) { return l.valor; }),
      cores: Paleta.variavel('--gov-azul'),
      eixoMoeda: true,
      rotuloSerie: rotuloValor(filtros)
    });

    PG.Tabelas.desenhar(
      document.getElementById('tabelaRegioes'),
      resultado.regioes,
      PG.Tabelas.colunasDimensao('Região', rotuloValor(filtros)),
      { dica: PG.Tabelas.dicaDimensao('Região', filtros) }
    );
  }

  function renderizarAnos(resultado, filtros) {
    PG.Graficos.barrasComLinha('graficoAnos', {
      rotulos: resultado.anos.map(function (l) { return l.chave; }),
      valores: resultado.anos.map(function (l) { return l.valor; }),
      valoresApoio: resultado.anos.map(function (l) { return l.propostas; }),
      eixoMoeda: true
    });

    PG.Graficos.legenda(document.getElementById('legendaAnos'), [
      { cor: Paleta.variavel('--gov-azul'), rotulo: 'Investimento',
        valor: F.moedaCurta(resultado.totais.valor) },
      { cor: Paleta.variavel('--gov-laranja'), rotulo: 'Propostas',
        valor: F.inteiro(resultado.totais.propostas) }
    ]);

    PG.Tabelas.desenhar(
      document.getElementById('tabelaAnos'),
      resultado.anos,
      PG.Tabelas.colunasDimensao('Ano', rotuloValor(filtros)),
      { dica: PG.Tabelas.dicaDimensao('Ano', filtros) }
    );
  }

  function renderizarMapa(resultado, filtros) {
    PG.Mapa.renderizar(document.getElementById('mapa'), resultado, filtros);
    PG.Mapa.renderizarEscala(document.getElementById('mapaEscala'), resultado);

    PG.Tabelas.desenhar(
      document.getElementById('tabelaUFs'),
      resultado.ufs.slice(0, 12),
      [
        { titulo: 'UF', obter: function (l) { return l.chave; } },
        { titulo: 'Propostas', numerica: true,
          obter: function (l) { return F.inteiro(l.propostas); } },
        { titulo: rotuloValor(filtros), numerica: true,
          obter: function (l) { return F.moedaCurta(l.valor); } },
        { titulo: 'Part.', numerica: true,
          obter: function (l) { return F.percentual(l.participacao, 1); } }
      ],
      { dica: PG.Tabelas.dicaDimensao('UF', filtros) }
    );
  }

  function renderizarFinanciamento(resultado, filtros) {
    // Bloco 1: execução financeira dos contratos (desembolsado × a desembolsar).
    var ef = resultado.execucaoFinanceira;
    var partes = [
      { chave: 'Desembolsado', valor: ef.desembolsado, cor: Paleta.variavel('--gov-verde') },
      { chave: 'A desembolsar', valor: ef.aDesembolsar, cor: Paleta.variavel('--gov-azul-claro') }
    ];
    PG.Graficos.rosca('graficoFontes', {
      rotulos: partes.map(function (l) { return l.chave; }),
      valores: partes.map(function (l) { return l.valor; }),
      cores: partes.map(function (l) { return l.cor; })
    });
    PG.Graficos.legenda(document.getElementById('legendaFontes'),
      partes.map(function (l) {
        return {
          cor: l.cor, rotulo: l.chave,
          valor: F.moedaCurta(l.valor) + ' · ' + F.razao(l.valor, ef.contratado, 1)
        };
      }));

    PG.Graficos.rosca('graficoAgentes', {
      rotulos: resultado.agentes.map(function (l) { return l.chave; }),
      valores: resultado.agentes.map(function (l) { return l.valor; }),
      cores: resultado.agentes.map(function (_, i) { return Paleta.sequencia(i); })
    });
    PG.Graficos.legenda(document.getElementById('legendaAgentes'),
      resultado.agentes.map(function (l, i) {
        return {
          cor: Paleta.sequencia(i), rotulo: l.chave,
          valor: F.moedaCurta(l.valor) + ' · ' + F.percentual(l.participacao, 1)
        };
      }));

    // Bloco 3: situação da execução (campo "Situação da execução" da base).
    PG.Graficos.barras('graficoCategorias', {
      rotulos: resultado.categorias.map(function (l) { return l.chave; }),
      valores: resultado.categorias.map(function (l) { return l.valor; }),
      cores: resultado.categorias.map(function (_, i) { return Paleta.sequencia(i + 2); }),
      eixoMoeda: true,
      horizontal: true,
      rotuloSerie: rotuloValor(filtros)
    });
    PG.Graficos.legenda(document.getElementById('legendaCategorias'),
      resultado.categorias.map(function (l, i) {
        return {
          cor: Paleta.sequencia(i + 2), rotulo: l.chave,
          valor: F.inteiro(l.propostas) + ' prop. · ' + F.moedaCurta(l.valor)
        };
      }));
  }

  /* --- Resumo executivo ---------------------------------------------------
     O texto vem da base (TEXTOS em gerar_dados.py); os números são calculados
     no recorte atual e inseridos ao final, para nunca ficarem defasados.    */

  function renderizarResumo(resultado, filtros) {
    var alvo = document.getElementById('resumoNumeros');
    if (!alvo) return;

    var lider = resultado.modos.length ? resultado.modos[0] : null;
    var regiaoLider = Util.ordenarPor(resultado.regioes,
      function (r) { return r.valor; }, true)[0];
    var ef = resultado.execucaoFinanceira;
    var c = resultado.componentes;
    var comps = c ? Util.ordenarPor(c.itens.filter(function (i) { return i.propostas > 0; }),
      function (i) { return i.propostas; }, true).slice(0, 3) : [];
    var porte = filtros.cenario === 'Consolidado' ? 'todos os portes' : 'porte ' + filtros.cenario;

    var partes = [
      'No recorte atual (' + porte + '), o painel acompanha <strong>' +
      F.inteiro(resultado.totaisSelecionado.propostas) + ' propostas selecionadas</strong>, ' +
      'somando <strong>' + F.moedaCurta(resultado.totaisSelecionado.valor) + '</strong> de apoio. ' +
      'Dessas, <strong>' + F.inteiro(resultado.totaisContratado.propostas) + '</strong> já foram ' +
      'contratadas, com <strong>' + F.moedaCurta(resultado.totaisContratado.valor) +
      '</strong> em contratos assinados (' +
      F.razao(resultado.totaisContratado.valor, resultado.totaisSelecionado.valor, 1) +
      ' do valor selecionado), dos quais <strong>' + F.moedaCurta(ef.desembolsado) +
      '</strong> já foram desembolsados (' + F.razao(ef.desembolsado, ef.contratado, 1) + ').',

      (lider ? 'A tipologia de maior investimento ' + rotuloValor(filtros).toLowerCase() +
        ' é <strong>' + Util.escapar(lider.chave) + '</strong>, com ' +
        F.percentual(lider.participacao, 1) + ' do total.' : '') +
      (comps.length ? ' Entre os componentes citados nos escopos, os mais frequentes são ' +
        comps.map(function (i) {
          return '<strong>' + Util.escapar(i.rotulo.toLowerCase()) + '</strong> (' +
                 F.inteiro(i.propostas) + ')';
        }).join(', ') + '.' : ''),

      'A carteira alcança <strong>' + F.inteiro(resultado.totais.municipios) +
      ' municípios</strong> em <strong>' + F.inteiro(resultado.totais.ufs) +
      ' unidades da federação</strong>' +
      (regiaoLider ? ', com concentração na região <strong>' + regiaoLider.chave +
        '</strong> (' + F.percentual(regiaoLider.participacao, 1) + ' do valor)' : '') + '.'
    ];

    alvo.innerHTML =
      '<div class="resumo-numeros">' +
        '<div class="resumo-numeros__titulo">Números principais</div>' +
        partes.map(function (p) { return '<p>' + p + '</p>'; }).join('') +
      '</div>';
  }

  /* --- Qualidade da base --------------------------------------------------
     Transparência sobre a base: quantos registros pedem conferência e por quê.
     Serve de insumo para a rotina de saneamento, não para julgar o programa. */

  function renderizarQualidade(resultado) {
    var alvo = document.getElementById('qualidade');
    if (!alvo) return;

    var meta = PG.Dados.meta || {};
    var dicionario = meta.dicionarioAlertas || {};
    var contagem = {};
    resultado.alertas.forEach(function (r) {
      r.alertas.forEach(function (a) { contagem[a] = (contagem[a] || 0) + 1; });
    });

    var chaves = Object.keys(contagem).sort(function (a, b) {
      return contagem[b] - contagem[a];
    });

    if (!chaves.length) {
      alvo.innerHTML = '<p>Nenhuma inconsistência detectada no recorte atual.</p>';
      return;
    }

    var linhas = chaves.map(function (c) {
      return { chave: c, descricao: dicionario[c] || c, quantidade: contagem[c] };
    });

    PG.Tabelas.desenhar(alvo, linhas, [
      { titulo: 'Ponto de conferência',
        obter: function (l) { return l.descricao; } },
      { titulo: 'Registros', numerica: true,
        obter: function (l) { return F.inteiro(l.quantidade); },
        total: function (ls) {
          return F.inteiro(Util.soma(ls, function (l) { return l.quantidade; }));
        } }
    ]);

    var nota = document.getElementById('qualidadeNota');
    if (nota) {
      nota.textContent = F.inteiro(resultado.alertas.length) +
        ' de ' + F.inteiro(resultado.recorte.length) +
        ' registros do recorte têm ao menos um ponto a conferir.';
    }
  }


  /* ======================================================================
     AÇÕES DA PÁGINA
     ====================================================================== */

  function ligarExportacao() {
    var botao = document.getElementById('btnExportar');
    var menu = document.getElementById('menuExportar');
    if (botao && menu) {
      botao.addEventListener('click', function (e) {
        e.stopPropagation();
        menu.classList.toggle('aberto');
      });
      document.addEventListener('click', function () { menu.classList.remove('aberto'); });
    }

    var acoes = {
      expImagem: function () { PG.Exportar.imagem(); },
      expPDF: function () { PG.Exportar.pdf(); },
      expCSV: function () {
        PG.Exportar.dados(PG.Dados.calcular(PG.Estado.valores));
      }
    };
    Object.keys(acoes).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function () {
        if (menu) menu.classList.remove('aberto');
        acoes[id]();
      });
    });
  }

  function preencherCabecalho(meta) {
    var t = meta.textos || {};
    var definir = function (id, valor) {
      var el = document.getElementById(id);
      if (el && valor) el.textContent = valor;
    };
    definir('tituloPainel', t.tituloPainel);
    definir('programaPainel', t.programa);
    definir('orgaoPainel', t.orgao);
    definir('subtituloPainel', t.subtitulo);
    definir('dataAtualizacao', 'Base atualizada em ' + (meta.dataAtualizacao || '—'));
    definir('rodapeFonte', t.fonte);
    definir('rodapeAviso', t.aviso);
    definir('rodapeOrigem', 'Origem: ' + (meta.origem || '—') +
      ' · Gerado em ' + (meta.geradoEm || '—').replace('T', ' ').slice(0, 16));

    var resumo = document.getElementById('resumoTexto');
    if (resumo && t.resumo) {
      resumo.innerHTML = t.resumo.map(function (p) {
        return '<p>' + Util.escapar(p) + '</p>';
      }).join('');
    }

    if (meta.mock) {
      var aviso = document.getElementById('avisoMock');
      if (aviso) {
        aviso.classList.remove('oculto');
        aviso.textContent = 'Atenção: o painel está exibindo DADOS FICTÍCIOS ' +
          '(base de demonstração). Rode gerar_dados.py apontando para a planilha ' +
          'oficial para carregar os dados reais.';
      }
    }
  }


  /* ======================================================================
     INÍCIO
     ====================================================================== */

  // Exposto para que o assistente responda sobre propostas usando EXATAMENTE o
  // mesmo agrupamento da tabela "Propostas desta seleção" — um único critério
  // de "o que é uma proposta" no painel inteiro.
  PG.Painel = {
    agregarPropostasSelecao: agregarPropostasSelecao,
    textoComponentesDaProposta: textoComponentesDaProposta,
    textoEntregasDaProposta: function () { return null; }
  };


  /* Ao girar o aparelho, a largura disponível muda e com ela o que cabe em
     cada bloco (o funil decide pelo espaço real, ver ajustarAoEspaco). Só
     redesenha quando a LARGURA muda: no celular, esconder a barra de endereço
     dispara resize a cada rolagem, e redesenhar ali seria desperdício. */
  var larguraAnterior = window.innerWidth;
  window.addEventListener('resize', Util.debounce(function () {
    remarcarRolagens();
    if (window.innerWidth === larguraAnterior) return;
    larguraAnterior = window.innerWidth;
    if (PG.Estado.assinantes.length) PG.Estado.notificar();
  }, 180));

  document.addEventListener('DOMContentLoaded', function () {
    Tema.iniciar();
    ligarExportacao();
    ligarAlternarPropostasSelecao();
    ligarAlternarComoLer();

    PG.Dados.carregar().then(function () {
      var meta = PG.Dados.meta;
      preencherCabecalho(meta);
      montarFiltros(meta);
      PG.Estado.aoMudar(renderizar);
      PG.Estado.notificar();     // primeira renderização
    }).catch(function (erro) {
      var main = document.querySelector('main .container');
      if (main) {
        main.innerHTML = '<div class="bloco"><div class="bloco__corpo">' +
          '<div class="sem-resultado"><strong>Não foi possível carregar a base</strong>' +
          'Verifique se dados.json existe na pasta do projeto ou rode ' +
          'gerar_dados.py para gerá-lo.</div></div></div>';
      }
      console.error(erro);
    });
  });

})(window.PG);
