/* ============================================================================
   NÚCLEO / DADOS — carregamento, estado e agregações
   ----------------------------------------------------------------------------
   Fluxo:
       dados.json (ou dados-embutido.js)
            |
       Dados.carregar()            -> base bruta em memória
            |
       Estado (filtros)  --muda--> notifica assinantes
            |
       Dados.calcular()            -> recorte + todas as agregações
            |
       componentes renderizam

   Nenhum componente lê a base diretamente: todos recebem o resultado de
   calcular(). Assim, um filtro novo se propaga a todos sem alterar componente.
   ========================================================================== */

window.PG = window.PG || {};

(function (PG) {
  'use strict';

  var Util = PG.Util;

  /* ======================================================================
     1. CARREGAMENTO
     ====================================================================== */

  var Dados = {
    meta: null,
    registros: [],

    /**
     * Estratégia em três camadas, nesta ordem:
     *   1. fetch('dados.json')          — servidor HTTP, sempre a base corrente
     *   2. window.DADOS_PAINEL          — arquivo embutido, permite file://
     *   3. base mínima de demonstração  — evita tela em branco, marcada como MOCK
     */
    carregar: function (caminho) {
      var pacote = null;
      return fetch(caminho || 'dados.json', { cache: 'no-store' })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .catch(function () {
          if (window.DADOS_PAINEL) return window.DADOS_PAINEL;
          return Dados.baseDemonstracao();
        })
        .then(function (p) {
          pacote = p;
          Dados.meta = pacote.meta || {};
          Dados.registros = pacote.registros || [];
          return Dados;
        });
    },

    /* --- Base mínima de demonstração ------------------------------------
       MOCK. Só entra em cena se dados.json e dados-embutido.js falharem.
       Não representa nenhuma proposta real e sai marcada com mock: true. */
    baseDemonstracao: function () {
      var modos = ['Qualificação viária', 'Sistema viário estrutural',
                   'Qualificação viária e mobilidade ativa', 'Qualificação viária com estudos e planos'];
      var faixas = ['Até R$ 10 mi', 'R$ 10 a 30 mi', 'R$ 30 a 100 mi', 'Acima de R$ 100 mi'];
      var ufs = [['SP', 'Sudeste'], ['BA', 'Nordeste'], ['DF', 'Centro-Oeste'],
                 ['PR', 'Sul'], ['PA', 'Norte']];
      var etapas = ['contratado', 'contratado', 'aContratar', 'desistencia'];
      var registros = [];
      for (var i = 0; i < 40; i++) {
        var uf = ufs[i % ufs.length], modo = modos[i % modos.length];
        var etapa = etapas[i % etapas.length];
        var apoio = 40e6 + (i * 37e6) % 900e6;
        registros.push({
          id: i, tipo: 'Avançar Cidades', uf: uf[0], regiao: uf[1],
          municipio: 'Município ' + (i + 1), proponente: 'Proponente ' + (i + 1),
          empreendimento: '[DEMONSTRAÇÃO] Intervenção de ' + modo,
          modo: modo, tipologia: modo, categoria: 'Demonstração', fonte: 'FIN',
          agente: i % 3 ? 'CAIXA' : 'BRDE', situacao: 'Demonstração',
          faixa: faixas[i % 4], componentes: [], valorLiberado: 0,
          etapa: etapa, apoio: apoio,
          valorContratado: etapa === 'contratado' ? apoio * 0.8 : 0,
          km: 0, unidades: 0,
          anoPortaria: 2023 + (i % 4), rotuloAno: String(2023 + (i % 4)),
          noEscopo: true, alertas: []
        });
      }
      return {
        meta: {
          mock: true, dataAtualizacao: '—', origem: 'base de demonstração',
          escopo: { tiposNoEscopo: ['Avançar Cidades'] },
          componentes: [],
          opcoes: {
            cenarios: ['Consolidado'].concat(faixas),
            faixas: faixas, tipologias: modos,
            anos: ['2023', '2024', '2025', '2026'],
            regioes: ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'],
            modos: modos
          },
          qualidade: { registrosComAlerta: 0, porTipo: {} },
          dicionarioAlertas: {},
          textos: {
            tituloPainel: 'Painel de Monitoramento — Avançar Cidades',
            programa: 'Novo PAC · Avançar Cidades · Mobilidade Urbana',
            subtitulo: 'Base de demonstração',
            orgao: 'Secretaria Nacional de Mobilidade — SEMOB',
            resumo: ['Base de demonstração carregada porque dados.json não foi ' +
                     'encontrado. Rode gerar_dados.py para gerar a base real.'],
            fonte: '', aviso: ''
          }
        },
        registros: registros
      };
    }
  };


  /* ======================================================================
     2. ESTADO DOS FILTROS
     ====================================================================== */

  var Estado = {
    valores: {
      cenario: 'Consolidado',   // Consolidado | faixa de investimento (porte pelo apoio)
      visao: 'selecionado',      // contratado | selecionado
      ano: 'todos',
      regiao: 'todas',
      uf: 'todas',
      modo: 'todos',
      metricaInfra: 'valor'     // valor (tipologia) | componentes | faixa — bloco "O que o investimento entrega"
    },

    assinantes: [],

    /** Registra função chamada a cada mudança de filtro. */
    aoMudar: function (fn) { Estado.assinantes.push(fn); },

    definir: function (chave, valor) {
      if (Estado.valores[chave] === valor) return;
      Estado.valores[chave] = valor;
      Estado.notificar();
    },

    /** Define vários campos de uma vez, notificando uma única vez — usado
     *  quando um filtro precisa ajustar outro junto (ex.: escolher uma UF
     *  ajusta a Região automaticamente, ver ligarCascataUF em painel.js). */
    definirVarios: function (mudancas) {
      var mudou = false;
      Object.keys(mudancas).forEach(function (chave) {
        if (Estado.valores[chave] !== mudancas[chave]) {
          Estado.valores[chave] = mudancas[chave];
          mudou = true;
        }
      });
      if (mudou) Estado.notificar();
    },

    notificar: function () {
      var resultado = Dados.calcular(Estado.valores);
      Estado.assinantes.forEach(function (fn) { fn(resultado, Estado.valores); });
    },

    limpar: function () {
      Estado.valores.ano = 'todos';
      Estado.valores.regiao = 'todas';
      Estado.valores.uf = 'todas';
      Estado.valores.modo = 'todos';
      Estado.notificar();
    }
  };


  /* ======================================================================
     3. REGRAS DE RECORTE
     ====================================================================== */

  // Etapas que formam o universo "selecionado" (carteira viva + baixas).
  var ETAPAS_SELECIONADAS = ['contratado', 'aContratar', 'desistencia'];

  var Regras = {

    /** Aplica cenário + filtros globais. Não aplica a visão (contratado/selecionado). */
    recortar: function (registros, f) {
      return registros.filter(function (r) {
        if (!r.noEscopo) return false;
        // O seletor "Porte" (chave cenario) filtra pela faixa de investimento.
        if (f.cenario !== 'Consolidado' && r.faixa !== f.cenario) return false;
        if (f.ano !== 'todos' && r.rotuloAno !== f.ano) return false;
        if (f.regiao !== 'todas' && r.regiao !== f.regiao) return false;
        if (f.uf !== 'todas' && r.uf !== f.uf) return false;
        // Usa a mesma chave de porModo(): "Estudos e Projetos" é filtrado
        // pela categoria, não pelo modo literal do registro (ver seção 4).
        if (f.modo !== 'todos' && chaveModoOuCategoria(r) !== f.modo) return false;
        return true;
      });
    },

    contratados: function (lista) {
      return lista.filter(function (r) { return r.etapa === 'contratado'; });
    },

    selecionados: function (lista) {
      return lista.filter(function (r) {
        return ETAPAS_SELECIONADAS.indexOf(r.etapa) >= 0;
      });
    },

    /** Valor que representa cada registro conforme a visão escolhida:
     *  selecionado = Apoio; contratado = Valor contratado. */
    valorDe: function (registro, visao) {
      return visao === 'selecionado' ? registro.apoio : registro.valorContratado;
    },

    /** Mantido por compatibilidade com componentes herdados (sem custo por km). */
    valorCusto: function (registro, visao) {
      return Regras.valorDe(registro, visao);
    },

    /** Universo de registros conforme a visão escolhida. */
    universo: function (lista, visao) {
      return visao === 'selecionado'
        ? Regras.selecionados(lista) : Regras.contratados(lista);
    }
  };


  /* ======================================================================
     4. AGREGAÇÕES
     ====================================================================== */

  function totalizar(lista, visao) {
    return {
      propostas: lista.length,
      valor: Util.soma(lista, function (r) { return Regras.valorDe(r, visao); }),
      km: Util.soma(lista, function (r) { return r.km; }),
      unidades: Util.soma(lista, function (r) { return r.unidades; }),
      contratado: Util.soma(lista, function (r) { return r.valorContratado; }),
      desembolsado: Util.soma(lista, function (r) { return r.valorLiberado || 0; }),
      contrapartida: Util.soma(lista, function (r) { return r.contrapartida || 0; }),
      municipios: Util.unicos(lista, function (r) { return r.uf + '|' + r.municipio; }).length,
      ufs: Util.unicos(lista, function (r) { return r.uf; }).length
    };
  }

  /** Agregação genérica por dimensão. Usada por região, ano, UF, modo, fonte... */
  function porDimensao(lista, visao, obterChave) {
    var linhas = Util.agrupar(
      lista,
      obterChave,
      function (acc, r) {
        acc.propostas += 1;
        acc.valor += Regras.valorDe(r, visao);
        acc.valorCusto += Regras.valorCusto(r, visao);
        acc.migrados += r.migrado ? 1 : 0;
        acc.km += r.km;
        acc.unidades += r.unidades;
        acc.desembolsado += r.valorLiberado || 0;
        acc.contratado += r.valorContratado || 0;
        if (acc._mun.indexOf(r.uf + '|' + r.municipio) < 0) acc._mun.push(r.uf + '|' + r.municipio);
        acc.municipios = acc._mun.length;
      },
      function (chave) {
        return { chave: chave, propostas: 0, valor: 0, valorCusto: 0,
                 migrados: 0, km: 0, unidades: 0, desembolsado: 0, contratado: 0,
                 municipios: 0, _mun: [] };
      }
    );
    var total = Util.soma(linhas, function (l) { return l.valor; });
    linhas.forEach(function (l) {
      l.participacao = total ? l.valor / total : 0;
      delete l._mun;
    });
    return linhas;
  }

  /** Etapas do funil, com quantidade, valor e conversão em relação à anterior. */
  function montarFunil(recorte) {
    var selecionados = Regras.selecionados(recorte);
    var contratados = Regras.contratados(recorte);
    var comDesembolso = contratados.filter(function (r) { return (r.valorLiberado || 0) > 0; });

    var etapas = [
      {
        chave: 'selecionada', nome: 'Selecionadas',
        descricao: 'Aprovadas e com recurso reservado',
        quantidade: selecionados.length,
        valor: Util.soma(selecionados, function (r) { return Regras.valorDe(r, 'selecionado'); })
      },
      {
        chave: 'contratado', nome: 'Contratadas',
        descricao: 'Contrato assinado com o agente financeiro',
        quantidade: contratados.length,
        valor: Util.soma(contratados, function (r) { return r.valorContratado; })
      },
      {
        chave: 'desembolso', nome: 'Desembolsado',
        descricao: 'Recursos liberados pelo agente financeiro',
        quantidade: comDesembolso.length,
        valor: Util.soma(contratados, function (r) { return r.valorLiberado || 0; })
      }
    ];

    // Conversão em relação à etapa anterior, medida em valor financeiro (R$).
    // A primeira etapa (Selecionadas) é o marco zero do funil e não tem conversão.
    etapas.forEach(function (e, i) {
      if (i === 0) { e.conversao = null; return; }
      var anterior = etapas[i - 1].valor;
      e.conversao = anterior ? e.valor / anterior : 0;
    });

    // Composição da carteira selecionada — usada no detalhe do funil.
    var contarEtapa = function (chave) {
      return recorte.filter(function (r) { return r.etapa === chave; });
    };
    var aContratar = contarEtapa('aContratar');
    var desistencia = contarEtapa('desistencia');

    return {
      etapas: etapas,
      composicao: [
        { chave: 'contratado', nome: 'Contratadas', quantidade: contratados.length,
          valor: Util.soma(contratados, function (r) { return r.valorContratado; }) },
        { chave: 'aContratar', nome: 'A contratar', quantidade: aContratar.length,
          valor: Util.soma(aContratar, function (r) { return Regras.valorDe(r, 'selecionado'); }) },
        { chave: 'desistencia', nome: 'Desistências', quantidade: desistencia.length,
          valor: Util.soma(desistencia, function (r) { return Regras.valorDe(r, 'selecionado'); }) }
      ]
    };
  }

  /* ----------------------------------------------------------------------
     O QUE O INVESTIMENTO ENTREGA — medido pelo VALOR (decisão SEMOB,
     15/12/2026). Três leituras:
       tipologia    classificação exclusiva: soma 100% sem repetição
       componentes  escopos citados (pavimentação, drenagem...): NÃO aditivo
       faixa        porte da proposta pelo apoio
     ---------------------------------------------------------------------- */

  function chaveModoOuCategoria(r) {
    return r.tipologia || r.modo || 'Não classificado';
  }

  function ordenarPelaLista(linhas, lista) {
    if (!lista || !lista.length) return linhas;
    return linhas.slice().sort(function (a, b) {
      var ia = lista.indexOf(a.chave), ib = lista.indexOf(b.chave);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  }

  function porModo(lista, visao) {
    var linhas = porDimensao(lista, visao, chaveModoOuCategoria);
    return Util.ordenarPor(linhas, function (l) { return l.valor; }, true);
  }

  function porFaixa(lista, visao) {
    var faixas = ((Dados.meta || {}).opcoes || {}).faixas || [];
    return ordenarPelaLista(
      porDimensao(lista, visao, function (r) { return r.faixa || 'Não informada'; }), faixas);
  }

  /** Componentes citados no escopo. Uma proposta conta em todos os que cita,
   *  por isso as linhas NÃO se somam. */
  function agregarComponentes(universo, visao) {
    var dic = (Dados.meta && Dados.meta.componentes) || [];
    if (!dic.length) return null;
    var itens = dic.map(function (d) {
      return { chave: d.chave, rotulo: d.rotulo, grupo: d.grupo,
               propostas: 0, valor: 0, desembolsado: 0, registros: [] };
    });
    var porChave = {};
    itens.forEach(function (it) { porChave[it.chave] = it; });
    var semDetalhe = { propostas: 0, valor: 0 };
    universo.forEach(function (r) {
      var cs = r.componentes || [];
      if (!cs.length) {
        semDetalhe.propostas += 1;
        semDetalhe.valor += Regras.valorDe(r, visao);
      }
      cs.forEach(function (c) {
        var it = porChave[c];
        if (!it) return;
        it.propostas += 1;
        it.valor += Regras.valorDe(r, visao);
        it.desembolsado += r.valorLiberado || 0;
        it.registros.push(r);
      });
    });
    return { itens: itens, porChave: porChave, semDetalhe: semDetalhe,
             propostas: universo.length };
  }

  /** Execução financeira dos contratos do recorte (independe da visão). */
  function execucaoFinanceira(recorte) {
    var contratados = Regras.contratados(recorte);
    var contratado = Util.soma(contratados, function (r) { return r.valorContratado; });
    var desembolsado = Util.soma(contratados, function (r) { return r.valorLiberado || 0; });
    return {
      propostas: contratados.length,
      contratado: contratado,
      desembolsado: desembolsado,
      aDesembolsar: Math.max(0, contratado - desembolsado),
      percentual: contratado ? desembolsado / contratado : 0,
      semDesembolso: contratados.filter(function (r) { return !(r.valorLiberado > 0); }).length,
      integral: contratados.filter(function (r) {
        return r.valorContratado > 0 && (r.valorLiberado || 0) >= r.valorContratado - 0.01;
      }).length
    };
  }

  /** Ordena anos com "Anterior a 2023" sempre na frente. */
  function ordenarAnos(linhas) {
    return linhas.slice().sort(function (a, b) {
      var na = parseInt(a.chave, 10), nb = parseInt(b.chave, 10);
      if (isNaN(na)) return -1;
      if (isNaN(nb)) return 1;
      return na - nb;
    });
  }

  var ORDEM_REGIOES = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];

  /**
   * Ponto único de cálculo. Recebe os filtros e devolve tudo que a tela precisa.
   * Para acrescentar um indicador novo, some um campo aqui — os componentes
   * continuam recebendo o mesmo objeto.
   */
  Dados.calcular = function (f) {
    var recorte = Regras.recortar(Dados.registros, f);
    var universo = Regras.universo(recorte, f.visao);

    var regioes = porDimensao(universo, f.visao, function (r) { return r.regiao; });
    regioes.sort(function (a, b) {
      return ORDEM_REGIOES.indexOf(a.chave) - ORDEM_REGIOES.indexOf(b.chave);
    });

    return {
      filtros: f,
      recorte: recorte,
      universo: universo,

      totais: totalizar(universo, f.visao),
      totaisContratado: totalizar(Regras.contratados(recorte), 'contratado'),
      totaisSelecionado: totalizar(Regras.selecionados(recorte), 'selecionado'),

      funil: montarFunil(recorte),
      modos: porModo(universo, f.visao),
      faixas: porFaixa(universo, f.visao),
      componentes: agregarComponentes(universo, f.visao),
      execucaoFinanceira: execucaoFinanceira(recorte),
      entregas: null,
      migrados: { propostas: 0, parcela: 0, original: 0, percentual: 0 },
      regioes: regioes,
      anos: ordenarAnos(porDimensao(universo, f.visao, function (r) { return r.rotuloAno; })),
      ufs: Util.ordenarPor(
        porDimensao(universo, f.visao, function (r) { return r.uf; }),
        function (l) { return l.valor; }, true),
      fontes: porDimensao(universo, f.visao, function (r) {
        return r.fonte === 'OGU' ? 'OGU' : 'Financiamento (FGTS)';
      }),
      agentes: Util.ordenarPor(
        porDimensao(universo, f.visao, function (r) {
          var a = (r.agente || 'Não informado').toUpperCase();
          if (a.indexOf('CAIXA') >= 0) return 'CAIXA';
          if (a.indexOf('BNDES') >= 0) return 'BNDES';
          if (a.indexOf('BRDE') >= 0 || a.indexOf('BDRE') >= 0) return 'BRDE';
          if (a.indexOf('FOMENTO') >= 0) return 'Fomento Paraná';
          return 'Outros';
        }),
        function (l) { return l.valor; }, true),
      // "categoria" = Situação da execução (ver gerar_dados.py).
      categorias: Util.ordenarPor(
        porDimensao(universo, f.visao, function (r) { return r.categoria; }),
        function (l) { return l.valor; }, true),
      execucoes: Util.ordenarPor(
        porDimensao(universo, f.visao, function (r) { return r.categoria; }),
        function (l) { return l.valor; }, true),

      alertas: recorte.filter(function (r) { return r.alertas && r.alertas.length; })
    };
  };

  // Funções de agregação expostas para componentes que precisam recalcular
  // sobre uma sub-lista do universo (ex.: o assistente, ao responder sobre um
  // município) sem reimplementar nenhuma regra: o cálculo continua sendo este.
  Dados.totalizar = totalizar;
  Dados.porDimensao = porDimensao;
  Dados.agregarComponentes = agregarComponentes;
  Dados.agregarEntregas = function () { return null; };   // sem quantitativos neste programa
  Dados.porFaixa = porFaixa;
  Dados.execucaoFinanceira = execucaoFinanceira;
  Dados.chaveModoOuCategoria = chaveModoOuCategoria;

  PG.Dados = Dados;
  PG.Estado = Estado;
  PG.Regras = Regras;

})(window.PG);
