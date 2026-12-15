/* ============================================================================
   COMPONENTE / INDICADORES — cartões do topo do painel
   ----------------------------------------------------------------------------
   Os cartões são declarados em uma lista de definições. Incluir, remover ou
   reordenar indicador é mexer em CARTOES, não no HTML nem na renderização.

   Cada definição:
     chave     identificador estável
     rotulo    texto curto acima do número
     acento    cor da borda esquerda (ver tokens.css)
     valor     (r, f) -> string principal
     unidade   (opcional) sufixo menor ao lado do número
     apoio     (r, f) -> linha de contexto abaixo
     dica      (r, f) -> conteúdo do tooltip
   ========================================================================== */

window.PG = window.PG || {};

(function (PG) {
  'use strict';

  var F = PG.Formato, Util = PG.Util, Dica = PG.Dica;

  function rotuloVisao(f) {
    return f.visao === 'selecionado' ? 'selecionado' : 'contratado';
  }


  var CARTOES = [
    {
      chave: 'investimento',
      acento: 'contratado',
      rotulo: function (r, f) {
        return f.visao === 'selecionado' ? 'Investimento selecionado'
                                         : 'Investimento contratado';
      },
      valor: function (r) { return F.moedaCurta(r.totais.valor); },
      apoio: function (r) {
        return F.inteiro(r.totais.propostas) + ' propostas';
      },
      dica: function (r, f) {
        return {
          titulo: 'Investimento ' + rotuloVisao(f),
          linhas: [
            ['Valor', F.moeda(r.totais.valor)],
            ['Propostas', F.inteiro(r.totais.propostas)],
            ['Ticket médio', F.moedaCurta(
              r.totais.propostas ? r.totais.valor / r.totais.propostas : 0)]
          ],
          nota: f.visao === 'selecionado'
            ? 'Soma do apoio das propostas selecionadas, incluindo as ainda não contratadas.'
            : 'Soma do valor efetivamente contratado com os agentes financeiros.'
        };
      }
    },
    {
      chave: 'conversao',
      acento: 'selecionado',
      rotulo: function () { return 'Conversão em contratação'; },
      valor: function (r) {
        return F.razao(r.totaisContratado.valor, r.totaisSelecionado.valor, 1);
      },
      apoio: function (r) {
        return F.inteiro(r.totaisContratado.propostas) + ' de ' +
               F.inteiro(r.totaisSelecionado.propostas) + ' propostas';
      },
      dica: function (r) {
        return {
          titulo: 'Conversão em contratação',
          linhas: [
            ['Selecionado', F.moedaCurta(r.totaisSelecionado.valor)],
            ['Contratado', F.moedaCurta(r.totaisContratado.valor)],
            ['A converter', F.moedaCurta(
              r.totaisSelecionado.valor - r.totaisContratado.valor)],
            ['Propostas convertidas', F.razao(
              r.totaisContratado.propostas, r.totaisSelecionado.propostas, 1)]
          ],
          nota: 'Percentual do valor selecionado que já virou contrato assinado.'
        };
      }
    },
    {
      chave: 'desembolso',
      acento: 'infra',
      rotulo: function () { return 'Valor desembolsado'; },
      valor: function (r) { return F.moedaCurta(r.execucaoFinanceira.desembolsado); },
      apoio: function (r) {
        var e = r.execucaoFinanceira;
        return F.razao(e.desembolsado, e.contratado, 1) + ' do valor contratado';
      },
      dica: function (r) {
        var e = r.execucaoFinanceira;
        return {
          titulo: 'Execução financeira dos contratos',
          linhas: [
            ['Contratado', F.moeda(e.contratado)],
            ['Desembolsado', F.moeda(e.desembolsado)],
            ['A desembolsar', F.moedaCurta(e.aDesembolsar)],
            ['Contratos', F.inteiro(e.propostas)],
            ['Com desembolso integral', F.inteiro(e.integral)],
            ['Ainda sem desembolso', F.inteiro(e.semDesembolso)]
          ],
          nota: 'Valor liberado/desembolsado pelos agentes financeiros nos ' +
                'contratos do recorte. Não depende da visão Selecionado/Contratado.'
        };
      }
    },
    {
      chave: 'contrapartida',
      acento: 'rodante',
      rotulo: function () { return 'Contrapartida municipal'; },
      valor: function (r) { return F.moedaCurta(r.totais.contrapartida); },
      apoio: function (r) {
        var apoio = Util.soma(r.universo, function (x) { return x.apoio; });
        return F.razao(r.totais.contrapartida, apoio, 1) + ' sobre o apoio';
      },
      dica: function (r, f) {
        var apoio = Util.soma(r.universo, function (x) { return x.apoio; });
        return {
          titulo: 'Contrapartida municipal',
          linhas: [
            ['Contrapartida', F.moeda(r.totais.contrapartida)],
            ['Apoio (financiamento)', F.moeda(apoio)],
            ['Investimento total', F.moedaCurta(apoio + r.totais.contrapartida)]
          ],
          nota: 'Recursos próprios dos municípios nas propostas ' + rotuloVisao(f) +
                's, conforme registrado na base.'
        };
      }
    },
    {
      chave: 'alcance',
      acento: 'alcance',
      rotulo: function () { return 'Alcance territorial'; },
      valor: function (r) { return F.inteiro(r.totais.municipios); },
      unidade: 'municípios',
      apoio: function (r) {
        return F.inteiro(r.totais.ufs) + ' unidades da federação';
      },
      dica: function (r) {
        var top = r.ufs.slice(0, 5).map(function (u) {
          return [u.chave, F.moedaCurta(u.valor)];
        });
        return {
          titulo: 'Alcance territorial',
          linhas: [['Municípios', F.inteiro(r.totais.municipios)],
                   ['UFs', F.inteiro(r.totais.ufs)]].concat(top),
          nota: 'Municípios distintos citados como município principal da proposta.'
        };
      }
    }
  ];


  var Indicadores = {

    /** Desenha ou atualiza os cartões dentro do container informado. */
    renderizar: function (container, resultado, filtros) {
      if (!container) return;
      container.innerHTML = '';

      CARTOES.forEach(function (def) {
        var valor = def.valor(resultado, filtros);
        var cartao = Util.el('div', {
          'class': 'indicador',
          'data-acento': def.acento,
          'data-cartao': def.chave
        }, [
          Util.el('div', { 'class': 'indicador__rotulo',
                           texto: def.rotulo(resultado, filtros) }),
          Util.el('div', { 'class': 'indicador__valor' }, [
            document.createTextNode(valor),
            def.unidade
              ? Util.el('span', { 'class': 'indicador__unidade',
                                  texto: ' ' + def.unidade })
              : null
          ]),
          Util.el('div', { 'class': 'indicador__apoio',
                           texto: def.apoio(resultado, filtros) })
        ]);

        Dica.ligar(cartao, function () { return def.dica(resultado, filtros); });
        container.appendChild(cartao);
      });
    },

    definicoes: CARTOES
  };

  PG.Indicadores = Indicadores;

})(window.PG);
