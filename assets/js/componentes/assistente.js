/* ============================================================================
   COMPONENTE / ASSISTENTE — ajuda para entender o painel
   ----------------------------------------------------------------------------
   Um assistente de conversa que roda INTEIRO no navegador: não usa IA
   externa, não envia pergunta nem dado para lugar nenhum e funciona offline.

   Princípios
   1. Nenhum número é escrito à mão. Toda quantidade citada numa resposta é
      calculada na hora por Dados.calcular / Dados.totalizar /
      Dados.agregarEntregas — as mesmas funções que alimentam a tela. Por isso
      a resposta e o painel nunca divergem.
   2. Toda resposta diz o RECORTE usado (porte, visão, UF, ano...) e traz
      botões para levar o usuário ao número: aplicar o recorte no painel,
      abrir a lista de empreendimentos, ir até o bloco.
   3. As regras (o que é "selecionado", "tipologia", "componente"...) vêm da base
      de conhecimento BASE_CONCEITOS abaixo — texto editável, separado da lógica.
   4. Quando não entende, diz que não entendeu e mostra o que sabe responder.
      Não inventa.

   Fluxo:  pergunta -> normalizar -> extrair entidades (UF, ano, tipologia...)
           -> decidir a intenção -> calcular -> montar resposta + ações.

   Teste automatizado: PG.Assistente.responder(texto) devolve
   { html, fatos, acoes, sugestoes } sem tocar na tela; "fatos" traz os números
   crus usados na resposta (ver auditoria/f_assistente.js).
   ========================================================================== */

window.PG = window.PG || {};

(function (PG) {
  'use strict';

  var F = PG.Formato, Util = PG.Util;

  /* ======================================================================
     1. TEXTO: normalização e detecção de frases
     ====================================================================== */

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /** A frase aparece como palavras inteiras? (texto já normalizado) */
  function tem(n, frase) { return (' ' + n + ' ').indexOf(' ' + frase + ' ') >= 0; }
  function temAlgum(n, frases) {
    for (var i = 0; i < frases.length; i++) if (tem(n, frases[i])) return frases[i];
    return null;
  }
  function escHtml(t) { return Util.escapar(t); }

  /* ======================================================================
     2. ENTIDADES: o que a pergunta cita (UF, região, ano, tipologia...)
     ====================================================================== */

  var UFS = ['AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA',
             'PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];

  // Siglas que também são palavras comuns em português: só valem em MAIÚSCULAS.
  var UF_SIGLA_MINUSCULA_OK = ['sp','rj','mg','ba','ce','pr','rs','sc','df','go','mt',
                               'ms','pb','pi','rn','ro','rr'];

  var NOME_UF = [
    ['mato grosso do sul', 'MS'], ['rio grande do norte', 'RN'],
    ['rio grande do sul', 'RS'], ['espirito santo', 'ES'], ['distrito federal', 'DF'],
    ['santa catarina', 'SC'], ['minas gerais', 'MG'], ['mato grosso', 'MT'],
    ['rio de janeiro', 'RJ'], ['sao paulo', 'SP'], ['pernambuco', 'PE'],
    ['tocantins', 'TO'], ['maranhao', 'MA'], ['amazonas', 'AM'], ['alagoas', 'AL'],
    ['sergipe', 'SE'], ['rondonia', 'RO'], ['roraima', 'RR'], ['paraiba', 'PB'],
    ['parana', 'PR'], ['bahia', 'BA'], ['ceara', 'CE'], ['goias', 'GO'],
    ['piaui', 'PI'], ['amapa', 'AP'], ['acre', 'AC'], ['estado do para', 'PA']
  ];

  var NOME_REGIAO = [
    ['centro oeste', 'Centro-Oeste'], ['nordeste', 'Nordeste'], ['sudeste', 'Sudeste'],
    ['norte', 'Norte'], ['sul', 'Sul']
  ];

  // Tipologias (valores do filtro "Tipo de investimento") e as palavras que
  // as evocam. A ordem importa: frases mais longas primeiro.
  var FRASES_TIPOLOGIA = [
    ['Qualificação viária com estudos e planos', ['qualificacao viaria com estudos e planos',
      'com estudos e planos', 'estudos e planos', 'plano de mobilidade', 'planos de mobilidade']],
    ['Qualificação viária e mobilidade ativa', ['qualificacao viaria e mobilidade ativa',
      'mobilidade ativa', 'transporte nao motorizado']],
    ['Sistema viário estrutural', ['sistema viario estrutural', 'viario estrutural',
      'anel viario', 'aneis viarios']],
    ['Transporte público coletivo', ['transporte publico coletivo', 'transporte coletivo']],
    ['Estudos, projetos e planos', ['so estudos', 'apenas estudos', 'somente estudos']],
    ['Qualificação viária', ['qualificacao viaria', 'qualificacoes viarias']]
  ];

  // Sem quantitativos neste programa: nenhuma palavra é "item medido".
  var PALAVRAS_DE_ENTREGA = [];
  var SO_ITEM = [];

  /** Remove da cópia do texto a frase já reconhecida, para ela não ser lida
   *  de novo como outra entidade ("veículo leve sobre trilhos" ≠ "veículos"). */
  function consumir(n, frase) {
    return (' ' + n + ' ').split(' ' + frase + ' ').join('  ').trim();
  }

  function municipiosDaBase() {
    var mapa = {};
    (PG.Dados.registros || []).forEach(function (r) {
      if (!r.noEscopo || !r.municipio) return;
      var k = norm(r.municipio);
      if (k.length >= 4 && !mapa[k]) mapa[k] = r.municipio;
    });
    return mapa;
  }

  var PREPOSICOES_DE_RECORTE = ['em', 'no', 'na', 'nos', 'nas', 'para', 'entre', 'dentro'];

  /** 'escopo' se a frase vem logo depois de "em/no/na/para..."; senão 'item'. */
  function papelDaPalavra(n, frase) {
    var texto = ' ' + n + ' ', i = texto.indexOf(' ' + frase + ' ');
    if (i < 0) return 'item';
    var antes = texto.slice(0, i).trim().split(/\s+/);
    var anterior = antes[antes.length - 1];
    return PREPOSICOES_DE_RECORTE.indexOf(anterior) >= 0 ? 'escopo' : 'item';
  }

  function extrairEntidades(original) {
    var n = norm(original);
    var e = { ufs: [], regiao: null, ano: null, tipologias: [], tipologiaVia: {},
              municipio: null, cenario: null, visao: null, restante: n };

    // --- Ano -----------------------------------------------------------
    // Anos válidos = os da base (filtro "Ano da portaria").
    var anosBase = ((PG.Dados.meta || {}).opcoes || {}).anos || [];
    var a = n.match(/\b(20\d{2})\b/);
    if (a && anosBase.indexOf(a[1]) >= 0) { e.ano = a[1]; n = n.replace(a[1], ' '); }

    // --- Município (antes da UF: "São Paulo" cidade x estado) ------------
    // "São Paulo" é cidade ou estado? Só vira cidade quando a pergunta diz
    // "município de São Paulo" — "qual município tem mais obras em São Paulo"
    // está perguntando pelo estado.
    function pedeCidade(nome) {
      return tem(n, 'municipio de ' + nome) || tem(n, 'cidade de ' + nome) ||
             tem(n, 'municipio ' + nome) || tem(n, 'cidade ' + nome);
    }
    var muns = municipiosDaBase();
    var nomes = Object.keys(muns).sort(function (x, y) { return y.length - x.length; });
    for (var i = 0; i < nomes.length; i++) {
      if (!tem(n, nomes[i])) continue;
      var ehNomeDeUF = NOME_UF.some(function (p) { return p[0] === nomes[i]; });
      if (ehNomeDeUF && !pedeCidade(nomes[i])) continue;  // "São Paulo" = estado, salvo pedido
      // "Rio Grande" é um município do RS, mas em "no Rio Grande do Sul" essas
      // duas palavras são o começo do nome do estado, não a cidade.
      var dentroDeUF = NOME_UF.some(function (par) {
        return par[0] !== nomes[i] && par[0].indexOf(nomes[i]) >= 0 && tem(n, par[0]);
      });
      if (dentroDeUF && !pedeCidade(nomes[i])) continue;
      e.municipio = muns[nomes[i]];
      n = consumir(n, nomes[i]);
      break;
    }

    // --- UF: nomes e siglas --------------------------------------------
    NOME_UF.forEach(function (p) {
      if (tem(n, p[0]) && e.ufs.indexOf(p[1]) < 0) {
        e.ufs.push(p[1]); n = consumir(n, p[0]);
      }
    });
    (original.match(/\b[A-Z]{2}\b/g) || []).forEach(function (s) {
      if (UFS.indexOf(s) >= 0 && e.ufs.indexOf(s) < 0) e.ufs.push(s);
    });
    UF_SIGLA_MINUSCULA_OK.forEach(function (s) {
      if (tem(n, s) && e.ufs.indexOf(s.toUpperCase()) < 0) e.ufs.push(s.toUpperCase());
    });

    // --- Região --------------------------------------------------------
    NOME_REGIAO.forEach(function (p) {
      if (!e.regiao && tem(n, p[0])) {
        e.regiao = p[1];
        n = consumir(consumir(n, 'regiao ' + p[0]), p[0]);
      }
    });

    // --- Porte (cenário) e visão ----------------------------------------
    // Porte (faixa de apoio): o seletor "Porte" do topo usa a chave cenario.
    if (/\b(ate|menos de|abaixo de) (r )?10 (mi|milhoes|milhao)\b|\bpequeno porte\b/.test(n)) {
      e.cenario = 'Até R$ 10 mi';
    } else if (/\b(de )?(r )?10 a (r )?30 (mi|milhoes)\b/.test(n)) {
      e.cenario = 'R$ 10 a 30 mi';
    } else if (/\b(de )?(r )?30 a (r )?100 (mi|milhoes)\b|\bmedio porte\b/.test(n)) {
      e.cenario = 'R$ 30 a 100 mi';
    } else if (/\b(acima de|mais de|maiores que|maior que) (r )?100 (mi|milhoes)\b|\bgrande porte\b/.test(n)) {
      e.cenario = 'Acima de R$ 100 mi';
    } else if (temAlgum(n, ['todos os portes', 'consolidado'])) {
      e.cenario = 'Consolidado';
    }
    if (e.cenario && e.cenario !== 'Consolidado') {
      // "nas propostas de até R$ 10 milhões": a expressão inteira é o recorte.
      n = n.replace(/\b((nas|das|as|em|com|para) propostas )?(de )?(porte )?((ate|menos de|abaixo de|acima de|mais de|maiores que|maior que) )?(r )?\d+( a (r )?\d+)? (mi|milhoes|milhao)\b/, ' ')
           .replace(/\b((nas|das|as|em|com|para) propostas )?(de )?(pequeno|medio|grande) porte\b/, ' ');
    }
    var pedeDiferenca = /\b(diferenca|diferencas|versus|vs)\b/.test(n);
    if (!pedeDiferenca) {
      if (/\bcontratad[oa]s?\b|\bcontratou\b/.test(n) &&
          !/a contratar/.test(n)) e.visao = 'contratado';
      else if (/\bselecionad[oa]s?\b/.test(n)) e.visao = 'selecionado';
    }

    // --- Tipologia ------------------------------------------------------
    // Algumas palavras servem de RECORTE ("veículos em BRT") e de ITEM medido
    // ("km de corredores"). O papel vem da palavra que a antecede: "em/no/na/
    // para..." indica recorte; qualquer outra indica item. Palavras de item
    // ficam no texto de entregas e só viram recorte se a pergunta não for de
    // entregas (ver responder: tipologiasAmbiguas).
    e.tipologiasAmbiguas = [];
    e.restanteEntregas = consumir(n, 'veiculo leve sobre trilhos');
    FRASES_TIPOLOGIA.forEach(function (par) {
      par[1].forEach(function (frase) {
        if (!tem(n, frase)) return;
        var sobreposta = PALAVRAS_DE_ENTREGA.indexOf(frase) >= 0;
        var papel = SO_ITEM.indexOf(frase) >= 0 ? 'item'
          : (!sobreposta || papelDaPalavra(n, frase) === 'escopo' ? 'escopo' : 'item');
        if (papel === 'escopo') {
          if (e.tipologias.indexOf(par[0]) < 0) {
            e.tipologias.push(par[0]);
            e.tipologiaVia[par[0]] = frase;
          }
          e.restanteEntregas = consumir(e.restanteEntregas, frase);
        } else if (e.tipologiasAmbiguas.indexOf(par[0]) < 0) {
          e.tipologiasAmbiguas.push(par[0]);
          e.tipologiaVia[par[0]] = frase;
        }
        n = consumir(n, frase);
      });
    });

    e.restante = n;
    return e;
  }

  /* ======================================================================
     3. CÁLCULO: sempre pelas funções do painel
     ====================================================================== */

  function filtrosDaTela() {
    var v = PG.Estado.valores;
    return { cenario: v.cenario, visao: v.visao, ano: v.ano, regiao: v.regiao,
             uf: v.uf, modo: v.modo, metricaInfra: v.metricaInfra };
  }

  /** Monta o recorte pedido. Se a pergunta cita alguma dimensão (UF, região,
   *  ano, tipologia, município), as dimensões NÃO citadas ficam em "todos";
   *  porte e visão continuam as da tela, salvo se citadas. Sem nenhuma
   *  entidade, vale exatamente o que está na tela. */
  function resolverEscopo(ents, ufEspecifica, tipologiaEspecifica) {
    var f = filtrosDaTela();
    var citouDimensao = ents.ufs.length || ents.regiao || ents.ano ||
      ents.tipologias.length || ents.municipio;
    if (citouDimensao) {
      f.ano = 'todos'; f.regiao = 'todas'; f.uf = 'todas'; f.modo = 'todos';
    }
    if (ents.ano) f.ano = ents.ano;
    var uf = ufEspecifica !== undefined ? ufEspecifica : ents.ufs[0];
    if (uf) f.uf = uf; else if (ents.regiao) f.regiao = ents.regiao;
    var tip = tipologiaEspecifica !== undefined ? tipologiaEspecifica : ents.tipologias[0];
    if (tip) f.modo = tip;
    if (ents.cenario) f.cenario = ents.cenario;
    if (ents.visao) f.visao = ents.visao;
    return { f: f, municipio: ents.municipio || null,
             daTela: !citouDimensao && !ents.cenario && !ents.visao };
  }

  /** Expande "SP e RJ" ou "drenagem e calçadas" em um recorte por item (dimensões
   *  exclusivas entre si, então as linhas podem ser somadas). */
  function expandirEscopos(ents, ignorarTipologia) {
    var tips = ignorarTipologia ? [] : ents.tipologias;
    if (ents.ufs.length > 1) {
      return ents.ufs.map(function (uf) {
        return { rotulo: uf, esc: resolverEscopo(ents, uf) };
      });
    }
    if (tips.length > 1) {
      return tips.map(function (t) {
        return { rotulo: t, esc: resolverEscopo(ents, undefined, t) };
      });
    }
    var esc = ignorarTipologia
      ? resolverEscopoSemTipologia(ents) : resolverEscopo(ents);
    return [{ rotulo: null, esc: esc }];
  }

  function resolverEscopoSemTipologia(ents) {
    var copia = {};
    Object.keys(ents).forEach(function (k) { copia[k] = ents[k]; });
    copia.tipologias = [];
    return resolverEscopo(copia);
  }

  /** Quando a pergunta cita várias UFs ou tipologias, o cabeçalho lista todas. */
  function multiDe(itens, ents) {
    if (itens.length < 2) return null;
    return { dim: ents.ufs.length > 1 ? 'uf' : 'modo',
             rotulos: itens.map(function (i) { return i.rotulo; }) };
  }

  function nomeMunicipioIgual(a, b) { return norm(a) === norm(b); }

  /** Calcula tudo de um recorte. Município não é filtro do painel: quando
   *  citado, filtra-se a lista e as MESMAS funções agregam o resultado. */
  function calcular(esc) {
    var r = PG.Dados.calcular(esc.f);
    var mun = esc.municipio;
    function porMun(l) {
      return mun ? l.filter(function (x) { return nomeMunicipioIgual(x.municipio, mun); }) : l;
    }
    var recorte = porMun(r.recorte), universo = porMun(r.universo);
    var sel = PG.Regras.selecionados(recorte), con = PG.Regras.contratados(recorte);
    var D = PG.Dados;
    return {
      esc: esc, f: esc.f, r: r, recorte: recorte, universo: universo,
      sel: sel, con: con,
      tot: D.totalizar(universo, esc.f.visao),
      totSel: D.totalizar(sel, 'selecionado'),
      totCon: D.totalizar(con, 'contratado'),
      entregas: null,
      componentes: D.agregarComponentes(universo, esc.f.visao),
      ef: D.execucaoFinanceira(recorte),
      modos: D.porDimensao(universo, esc.f.visao, D.chaveModoOuCategoria)
        .sort(function (a, b) { return b.valor - a.valor; })
    };
  }

  /** Item de componente do recorte (valor, propostas, desembolsado). */
  function itemComponente(c, chave) {
    return (c.componentes && c.componentes.porChave && c.componentes.porChave[chave]) ||
      { chave: chave, rotulo: rotuloComponente(chave), propostas: 0, valor: 0, desembolsado: 0, registros: [] };
  }
  function rotuloComponente(chave) {
    var m = (PG.Dados.meta.componentes || []).filter(function (x) { return x.chave === chave; })[0];
    return m ? m.rotulo : chave;
  }
  function temComponente(r, chave) { return (r.componentes || []).indexOf(chave) >= 0; }

  /* ======================================================================
     4. DESCRIÇÃO DO RECORTE E FORMATAÇÃO
     ====================================================================== */

  function descreverRecorte(esc, semVisao, multi) {
    var f = esc.f, p = [f.cenario === 'Consolidado' ? 'Todos os portes' : 'Porte ' + f.cenario];
    if (!semVisao) p.push(f.visao === 'selecionado' ? 'Selecionado' : 'Contratado');
    if (f.ano !== 'todos') p.push('ano ' + f.ano);
    if (f.regiao !== 'todas') p.push('região ' + f.regiao);
    if (multi && multi.dim === 'uf') p.push('UFs ' + multi.rotulos.join(', '));
    else if (f.uf !== 'todas') p.push('UF ' + f.uf);
    if (esc.municipio) p.push('município ' + esc.municipio);
    if (multi && multi.dim === 'modo') p.push('tipologias ' + multi.rotulos.join(', '));
    else if (f.modo !== 'todos') p.push('tipologia ' + f.modo);
    var livres = [];
    if (f.ano === 'todos') livres.push('ano');
    if (f.regiao === 'todas' && f.uf === 'todas' && !(multi && multi.dim === 'uf')) livres.push('região/UF');
    if (f.modo === 'todos' && !(multi && multi.dim === 'modo')) livres.push('tipologia');
    var txt = p.map(esc2).join(' · ');
    if (livres.length && !esc.daTela) txt += ' <span class="assistente__suave">(sem filtro de ' + livres.join(', ') + ')</span>';
    return '<div class="assistente__recorte"><strong>Recorte:</strong> ' + txt +
      (esc.daTela ? ' <span class="assistente__suave">(o que está na tela)</span>' : '') + '</div>';
  }
  function esc2(t) { return escHtml(t); }

  function plural(n, um, varios) { return F.inteiro(n) + ' ' + (n === 1 ? um : varios); }
  function lista(itens) {
    return '<ul class="assistente__lista">' + itens.map(function (i) {
      return '<li>' + i + '</li>';
    }).join('') + '</ul>';
  }
  function ident(r) {
    if (r.proposta && r.proposta !== 's/n') return 'proposta ' + escHtml(r.proposta);
    if (r.contrato) return 'contrato ' + escHtml(r.contrato);
    return 'linha ' + escHtml(r.id) + ' da base';
  }

  /* ======================================================================
     5. AÇÕES (botões das respostas)
     ====================================================================== */

  function aplicarRecorteNoPainel(esc) {
    var f = esc.f;
    function clicarSeg(id, valor) {
      var b = document.querySelector('#' + id + ' button[data-valor="' + valor + '"]');
      if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    }
    function definirSelect(id, valor) {
      var s = document.getElementById(id);
      if (!s || s.value === valor) return;
      s.value = valor;
      s.dispatchEvent(new Event('change'));
    }
    clicarSeg('filtroCenario', f.cenario);
    clicarSeg('filtroVisao', f.visao);
    var limpar = document.getElementById('btnLimparFiltros');
    if (limpar) limpar.click();
    if (f.ano !== 'todos') definirSelect('filtroAno', f.ano);
    if (f.uf !== 'todas') definirSelect('filtroUF', f.uf);          // a cascata ajusta a região
    else if (f.regiao !== 'todas') definirSelect('filtroRegiao', f.regiao);
    if (f.modo !== 'todos') definirSelect('filtroModo', f.modo);
  }

  function destacar(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('assistente-destaque');
    void el.offsetWidth;
    el.classList.add('assistente-destaque');
    setTimeout(function () { el.classList.remove('assistente-destaque'); }, 2600);
  }

  function blocoPorTitulo(texto) {
    var alvo = norm(texto), achado = null;
    Array.prototype.forEach.call(document.querySelectorAll('.bloco__titulo'), function (h) {
      if (!achado && norm(h.textContent).indexOf(alvo) >= 0) achado = h.closest('.bloco');
    });
    return achado;
  }

  function abrirBloco(botaoId, corpoId) {
    var b = document.getElementById(botaoId), c = document.getElementById(corpoId);
    if (b && c && c.classList.contains('oculto')) b.click();
    return c;
  }

  function abrirLinhaDeEntrega(rotulo) {
    var b = document.querySelector('#metricaInfra button[data-valor="componentes"]');
    if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
    setTimeout(function () {
      var linhas = document.querySelectorAll('#infraestrutura .infra__linha--abrivel');
      var alvo = Array.prototype.filter.call(linhas, function (l) {
        var nome = l.querySelector('.infra__nome');
        return nome && nome.textContent === rotulo;
      })[0];
      if (alvo) {
        if (alvo.getAttribute('aria-expanded') !== 'true') alvo.click();
        destacar(alvo);
      } else {
        destacar(blocoPorTitulo('O que o investimento entrega'));
      }
    }, 60);
  }

  var EXECUTAR = {
    aplicar: function (a) { aplicarRecorteNoPainel(a.esc); destacar(document.getElementById('indicadores')); },
    entrega: function (a) { aplicarRecorteNoPainel(a.esc); abrirLinhaDeEntrega(a.rotuloEntrega); },
    propostas: function (a) {
      aplicarRecorteNoPainel(a.esc);
      abrirBloco('btnAlternarPropostasSelecao', 'propostasSelecaoCorpo');
      destacar(document.getElementById('propostasSelecaoCorpo'));
    },
    bloco: function (a) { destacar(blocoPorTitulo(a.titulo)); },
    comoLer: function () {
      abrirBloco('btnAlternarComoLer', 'comoLerCorpo');
      destacar(blocoPorTitulo('Como ler este painel'));
    },
    csv: function () { PG.Exportar.dados(PG.Dados.calcular(PG.Estado.valores)); },
    limpar: function () {
      var l = document.getElementById('btnLimparFiltros'); if (l) l.click();
    }
  };

  /* ======================================================================
     6. BASE DE CONHECIMENTO — as regras do painel, em linguagem direta
        (editar aqui; cada item é independente)
        chaves: frases (já sem acento) que evocam o tema; peso = nº de palavras
     ====================================================================== */

  var BASE_CONCEITOS = [
    {
      id: 'selecionado_contratado',
      titulo: 'Selecionado × Contratado',
      chaves: ['diferenca entre selecionado e contratado', 'selecionado e contratado',
               'selecionado ou contratado', 'o que e selecionado', 'o que e contratado',
               'o que significa selecionado', 'o que significa contratado', 'visao',
               'selecionado x contratado', 'contratado x selecionado'],
      html: function () {
        return '<p><strong>Selecionado</strong> é tudo o que foi aprovado com recurso ' +
          'reservado: propostas já contratadas, propostas ainda a contratar e as ' +
          'desistências, pelo valor de <em>apoio</em>. <strong>Contratado</strong> é só o que ' +
          'já tem contrato assinado com o agente financeiro, pelo <em>valor contratado</em>.</p>' +
          '<p>A diferença é o que ainda falta converter em contrato. A <em>Conversão em ' +
          'contratação</em> é Contratado ÷ Selecionado, em R$.</p>' +
          '<p>Troque a visão no seletor <em>Visão</em>, no topo: ele muda todos os blocos de ' +
          'uma vez. O desembolso é sempre medido sobre os contratos.</p>';
      },
      sugestoes: ['Qual a conversão em contratação?', 'Quanto já foi desembolsado?']
    },
    {
      id: 'tipologia',
      titulo: 'Tipologia',
      chaves: ['tipologia', 'tipologias', 'tipo de investimento', 'tipos de investimento',
               'como e classificado', 'como sao classificados', 'classificacao', 'o que e qualificacao viaria',
               'sistema viario estrutural', 'mobilidade ativa', 'estudos e planos'],
      html: function () {
        var prev = (PG.Dados.meta.opcoes || {}).tipologiasPrevistas || [];
        return '<p>Cada proposta recebe <strong>uma única tipologia</strong>, a que melhor ' +
          'descreve o seu escopo, e entra nela com o <strong>valor integral</strong>. Por isso ' +
          'as tipologias somam o total, sem repetição. As previstas são:</p>' + lista(prev.map(escHtml)) +
          '<p>Quando o escopo combina obras viárias com mobilidade ativa ou com estudos e ' +
          'planos, vale a tipologia mais específica. A classificação está na aba ' +
          '<em>Classificação</em> da planilha de referência e é validada pela SEMOB.</p>';
      },
      acoes: [{ rotulo: 'Ir a “O que o investimento entrega”', tipo: 'bloco', titulo: 'O que o investimento entrega' }],
      sugestoes: ['Quanto foi para qualificação viária?', 'O que são componentes?']
    },
    {
      id: 'componentes',
      titulo: 'Componentes do escopo',
      chaves: ['componente', 'componentes', 'o que sao componentes', 'por componente',
               'pavimentacao', 'drenagem', 'calcadas', 'sinalizacao', 'nao se somam', 'nao aditivo'],
      html: function () {
        return '<p>Componentes são os escopos <strong>citados</strong> no nome ou na descrição ' +
          'de cada proposta: pavimentação e recapeamento, drenagem, sinalização, iluminação, ' +
          'obras estruturais, calçadas e acessibilidade, mobilidade ativa, transporte coletivo ' +
          'e estudos e planos.</p>' + lista([
            'Uma proposta conta em <strong>todos</strong> os componentes que cita, com o valor ' +
              'integral: <strong>as linhas não se somam</strong>.',
            'Muitas propostas são descritas apenas como “Qualificação Viária”, sem detalhar ' +
              'o escopo: elas ficam sem componente marcado.',
            'O valor não é repartido entre componentes, porque a base não traz o custo de cada parte.'
          ]);
      },
      acoes: [{ rotulo: 'Ir a “O que o investimento entrega”', tipo: 'bloco', titulo: 'O que o investimento entrega' }],
      sugestoes: ['Quantas propostas citam drenagem?', 'O que é tipologia?']
    },
    {
      id: 'porte',
      titulo: 'Porte (faixa de investimento)',
      chaves: ['porte', 'portes', 'faixa', 'faixas', 'faixa de investimento', 'faixa de apoio',
               'o que e porte', 'tamanho das propostas', 'consolidado', 'o que e consolidado'],
      html: function () {
        return '<p>O seletor <em>Porte (apoio)</em>, no topo, recorta as propostas pela faixa ' +
          'do valor de apoio:</p>' + lista([
            '<strong>Até R$ 10 mi</strong>', '<strong>R$ 10 a 30 mi</strong>',
            '<strong>R$ 30 a 100 mi</strong>', '<strong>Acima de R$ 100 mi</strong>'
          ]) + '<p><em>Todos</em> soma todas as faixas. A mesma leitura aparece em “O que o ' +
          'investimento entrega › Por porte”.</p>';
      },
      sugestoes: ['Quanto está nas propostas acima de 100 milhões?']
    },
    {
      id: 'valor_vs_entrega',
      titulo: 'Por que o painel não mostra quilômetros?',
      chaves: ['quilometros', 'km', 'metros quadrados', 'quantidade', 'quantidades', 'quanto entrega',
               'por que nao ha km', 'extensao', 'o que entrega'],
      html: function () {
        return '<p>A base do Avançar Cidades não registra quantitativos das intervenções ' +
          '(quilômetros, metros quadrados, unidades). Por decisão da SEMOB, o painel mede ' +
          '<strong>o que o investimento entrega pelo valor</strong>: tipologia, porte e ' +
          'componentes citados, além da seleção, da contratação e do desembolso.</p>';
      },
      sugestoes: ['O que é tipologia?', 'O que são componentes?']
    },
    {
      id: 'apoio_contratado',
      titulo: 'Apoio × valor contratado',
      chaves: ['apoio', 'o que e apoio', 'valor de apoio', 'diferenca entre apoio e contratado',
               'por que o contratado e menor', 'contratacao parcial'],
      html: function () {
        return '<p><strong>Apoio</strong> é o valor selecionado para a proposta (financiamento). ' +
          '<strong>Valor contratado</strong> é o que consta do contrato assinado com o agente ' +
          'financeiro — pode ser menor que o apoio numa contratação parcial.</p>' +
          '<p>A visão Selecionado usa o apoio; a visão Contratado, o valor contratado.</p>';
      },
      sugestoes: ['Qual a diferença entre selecionado e contratado?']
    },
    {
      id: 'desembolso',
      titulo: 'Desembolso',
      chaves: ['desembolso', 'desembolsado', 'desembolsos', 'liberado', 'valor liberado',
               'o que e desembolso', 'execucao financeira', 'a desembolsar'],
      html: function () {
        return '<p><strong>Desembolsado</strong> é o valor já liberado pelo agente financeiro ' +
          'nos contratos (coluna <em>Valor liberado/desembolsado</em> da base). A ' +
          '<em>execução financeira</em> é desembolsado ÷ contratado.</p>' +
          '<p>Aparece no cartão <em>Valor desembolsado</em>, na última etapa do funil e no ' +
          'bloco <em>Execução financeira</em>.</p>';
      },
      acoes: [{ rotulo: 'Ir a “Execução financeira”', tipo: 'bloco', titulo: 'Execução financeira' }],
      sugestoes: ['Quanto já foi desembolsado?']
    },
    {
      id: 'escopo',
      titulo: 'O que entra no painel',
      chaves: ['escopo', 'o que entra', 'quais propostas entram', 'habilitada', 'habilitadas',
               'desistencia da habilitacao', 'por que nao aparece', 'fora do escopo', 'recorte do painel'],
      html: function () {
        var todas = (PG.Dados.registros || []).length;
        return '<p>O painel considera as linhas da BASE GERAL com <strong>Tipo = Avançar ' +
          'Cidades</strong>. Dessas, entram nos números as propostas <strong>selecionadas</strong> ' +
          '(contratadas, a contratar e desistências). Propostas apenas habilitadas e desistências ' +
          'da habilitação ficam de fora, aqui e no Radar.</p>' +
          '<p>Na base carregada há ' + F.inteiro(todas) + ' registros do programa.</p>';
      },
      acoes: [{ rotulo: 'Abrir o Radar de Propostas', tipo: 'link', href: 'propostas.html' }]
    },
    {
      id: 'fontes_planilha',
      titulo: 'De onde vêm os dados',
      chaves: ['de onde vem', 'de onde vem os dados', 'fonte dos dados', 'planilha',
               'basededados', 'base de dados', 'aba classificacao', 'abas da planilha', 'bd novo pac'],
      html: function () {
        return '<p>Da planilha de referência do Avançar Cidades:</p>' + lista([
          '<strong>BASEDEDADOS</strong> — cópia da BASE GERAL do BD Novo PAC Unificado, uma ' +
            'linha por proposta: valores, situação, localização. Alimenta todos os números.',
          '<strong>Classificação</strong> — tipologia e componentes de cada proposta, ligados ' +
            'pelo número da proposta.',
          '<strong>Dados para Painel</strong> — os mesmos totais por fórmula, para conferência.'
        ]);
      },
      acoes: [{ rotulo: 'Ver “Como ler este painel”', tipo: 'comoLer' }]
    },
    {
      id: 'rastrear',
      titulo: 'Como conferir um número',
      chaves: ['como conferir', 'conferir um numero', 'de onde vem este numero', 'rastrear',
               'como confiro', 'auditar', 'verificar um numero', 'origem do numero'],
      html: function () {
        return '<ol class="assistente__lista">' +
          '<li>Em <em>O que o investimento entrega</em>, passe o mouse na tipologia ou no porte; ' +
          'em <em>Por componente</em>, clique na linha para abrir as propostas.</li>' +
          '<li>Em <em>Propostas desta seleção</em>, cada linha traz a proposta, a linha na base e os valores.</li>' +
          '<li>Com o número da proposta, localize o registro no Radar e na planilha.</li>' +
          '<li>Em Exportar › CSV, a base filtrada sai completa, em reais.</li></ol>';
      },
      acoes: [{ rotulo: 'Ver “Como ler este painel”', tipo: 'comoLer' },
              { rotulo: 'Abrir “Propostas desta seleção”', tipo: 'propostasTela' }]
    },
    {
      id: 'funil',
      titulo: 'Funil de conversão',
      chaves: ['funil', 'o que e o funil', 'etapas', 'conversao', 'o que e conversao', 'taxa de conversao'],
      html: function () {
        return '<p>O funil acompanha três etapas, medidas em valor (R$):</p>' + lista([
          '<strong>Selecionadas</strong> — apoio de todas as propostas selecionadas.',
          '<strong>Contratadas</strong> — valor dos contratos assinados.',
          '<strong>Desembolsado</strong> — valor já liberado nesses contratos.'
        ]) + '<p>A porcentagem de cada etapa é sobre a etapa anterior. O funil não depende ' +
          'da visão Selecionado/Contratado.</p>';
      },
      acoes: [{ rotulo: 'Ir ao funil', tipo: 'bloco', titulo: 'Funil de conversão' }],
      sugestoes: ['Qual a conversão em contratação?']
    },
    {
      id: 'cartoes',
      titulo: 'Cartões do topo',
      chaves: ['cartoes', 'cartao', 'indicadores do topo', 'numeros do topo', 'o que significam os cartoes'],
      html: function () {
        return lista([
          '<strong>Investimento selecionado/contratado</strong> — soma do recorte, conforme a visão.',
          '<strong>Conversão em contratação</strong> — contratado ÷ selecionado, em R$.',
          '<strong>Valor desembolsado</strong> — liberado nos contratos, e % do contratado.',
          '<strong>Contrapartida municipal</strong> — recursos próprios dos municípios.',
          '<strong>Alcance territorial</strong> — municípios e UFs atendidos.'
        ]);
      }
    },
    {
      id: 'fontes_recursos',
      titulo: 'Fonte de recursos',
      chaves: ['fgts', 'fonte de recursos', 'fin', 'pro transporte', 'financiamento', 'ogu'],
      html: function () {
        return '<p>As propostas do Avançar Cidades – Mobilidade Urbana são financiadas com ' +
          'recursos do <strong>FGTS</strong> (Pró-Transporte), registrados na base como fonte ' +
          '<em>FIN</em>, e operadas pelos agentes financeiros.</p>';
      }
    },
    {
      id: 'agente',
      titulo: 'Agente financeiro',
      chaves: ['agente financeiro', 'agentes financeiros', 'caixa', 'brde', 'fomento', 'fomento parana', 'o que e agente'],
      html: function () {
        return '<p>É a instituição que contrata e acompanha o financiamento com o município: ' +
          '<strong>CAIXA</strong>, <strong>BRDE</strong> ou agência de fomento (Fomento Paraná). ' +
          'O bloco <em>Agente financeiro</em> mostra a divisão do valor.</p>';
      },
      acoes: [{ rotulo: 'Ir a “Agente financeiro”', tipo: 'bloco', titulo: 'Agente financeiro' }]
    },
    {
      id: 'situacao_execucao',
      titulo: 'Situação do contrato × situação da execução',
      chaves: ['situacao da execucao', 'situacao do contrato', 'estagio', 'em contratacao',
               'nao iniciada', 'em execucao', 'concluido', 'concluida', 'status'],
      html: function () {
        return lista([
          '<strong>Situação do contrato</strong> — Contratada, Em ação preparatória (a contratar), ' +
            'Cancelada, Desistência.',
          '<strong>Situação da execução</strong> — como a base registra o andamento: Em contratação, ' +
            'Não iniciada, Em execução, Concluído. Alimenta o bloco <em>Situação da execução</em>.'
        ]);
      },
      acoes: [{ rotulo: 'Ir a “Situação da execução”', tipo: 'bloco', titulo: 'Situação da execução' }]
    },
    {
      id: 'ano',
      titulo: 'Ano da portaria',
      chaves: ['ano da portaria', 'portaria', 'evolucao por ano', 'o que e o ano'],
      html: function () {
        return '<p>É o ano da portaria de seleção da proposta (coluna <em>Ano portaria</em> da ' +
          'base). O filtro <em>Ano da portaria</em> e o gráfico <em>Evolução por ano</em> usam esse campo.</p>';
      }
    },
    {
      id: 'radar',
      titulo: 'Radar de Propostas',
      chaves: ['radar', 'radar de propostas', 'listagem', 'lista completa'],
      html: function () {
        return '<p>O <strong>Radar de Propostas</strong> lista uma linha por proposta, da mesma ' +
          'base do painel, com busca, filtro por coluna, ordenação e exportação. Traz tipologia, ' +
          'porte, apoio, contratado, desembolsado e situações.</p>';
      },
      acoes: [{ rotulo: 'Abrir o Radar', tipo: 'link', href: 'propostas.html' }]
    },
    {
      id: 'exportar',
      titulo: 'Exportar',
      chaves: ['exportar', 'baixar', 'download', 'csv', 'pdf', 'imagem', 'png'],
      html: function () {
        return '<p>No botão <em>Exportar</em>, no topo: imagem (PNG), PDF com os filtros aplicados ' +
          'e CSV com as propostas do recorte, valores em reais, tipologia, porte e componentes.</p>';
      },
      acoes: [{ rotulo: 'Exportar CSV agora', tipo: 'csv' }]
    },
    {
      id: 'filtros',
      titulo: 'Filtros',
      chaves: ['filtro', 'filtros', 'como filtrar', 'limpar filtros', 'como funciona o filtro'],
      html: function () {
        return '<p>Os filtros do topo — porte, visão, ano da portaria, região, UF e tipologia — ' +
          'recalculam todos os blocos. Escolher uma UF ajusta a região. Clicar numa tipologia ' +
          'ou num porte em “O que o investimento entrega” também filtra o painel.</p>';
      },
      acoes: [{ rotulo: 'Limpar filtros', tipo: 'limpar' }]
    },
    {
      id: 'atualizacao',
      titulo: 'Atualização da base',
      chaves: ['atualizacao', 'atualizado', 'quando foi atualizado', 'data da base', 'data de atualizacao'],
      html: function () {
        var m = PG.Dados.meta || {};
        return '<p>A base foi atualizada em <strong>' + escHtml(m.dataAtualizacao || '—') +
          '</strong>, a partir de <em>' + escHtml(m.origem || '—') + '</em>. A rotina semanal ' +
          'atualiza a BASE GERAL, a planilha de referência e roda o ETL e as auditorias.</p>';
      }
    },
    {
      id: 'qualidade',
      titulo: 'Qualidade da base',
      chaves: ['qualidade', 'qualidade da base', 'inconsistencia', 'inconsistencias', 'alerta', 'alertas', 'erro na base'],
      html: function () {
        var q = (PG.Dados.meta || {}).qualidade || {}, dic = (PG.Dados.meta || {}).dicionarioAlertas || {};
        var itens = Object.keys(q.porTipo || {}).sort(function (a, b) { return q.porTipo[b] - q.porTipo[a]; })
          .map(function (k) { return escHtml(dic[k] || k) + ': <strong>' + F.inteiro(q.porTipo[k]) + '</strong>'; });
        return '<p>O ETL confere a base a cada atualização. Pontos de conferência hoje (' +
          F.inteiro(q.registrosComAlerta || 0) + ' registros):</p>' +
          (itens.length ? lista(itens) : '<p>Nenhum.</p>') +
          '<p class="assistente__suave">Servem à rotina de saneamento com as coordenações; não alteram os números.</p>';
      }
    },
    {
      id: 'mapa',
      titulo: 'Mapa por UF',
      chaves: ['mapa', 'coropletico', 'cores do mapa', 'intensidade'],
      html: function () {
        return '<p>O mapa pinta cada UF pela intensidade do valor do recorte (selecionado ou ' +
          'contratado). Passe o mouse para ver valor, propostas e as principais tipologias.</p>';
      },
      acoes: [{ rotulo: 'Ir ao mapa', tipo: 'bloco', titulo: 'Investimento por unidade da federação' }]
    },
    {
      id: 'unidade',
      titulo: 'Valores em bilhões',
      chaves: ['bilhoes', 'bi', 'por que em bilhoes', 'unidade dos valores', 'milhoes', 'menor que 0 01'],
      html: function () {
        return '<p>Todos os valores em R$ aparecem em <strong>bilhões, com duas casas</strong>: ' +
          'R$ 0,14 bi ≈ R$ 140 milhões. Abaixo de R$ 5 milhões, “&lt; R$ 0,01 bi”. O CSV traz os valores cheios.</p>';
      }
    },
    {
      id: 'identificacao',
      titulo: 'Como identificar uma proposta',
      chaves: ['numero da proposta', 'como achar uma proposta', 'identificar proposta', 'contrato', 'linha da base', 'tci'],
      html: function () {
        return lista([
          '<strong>Número da proposta</strong> — chave principal (ex.: 441821102/2025).',
          '<strong>Contrato / TCI</strong> — quando a proposta já foi contratada.',
          '<strong>Linha da base</strong> — posição na BASEDEDADOS.'
        ]) + '<p>Pode me perguntar por qualquer um deles, ou pelo nome do município.</p>';
      }
    },
    {
      id: 'contrapartida',
      titulo: 'Contrapartida',
      chaves: ['contrapartida', 'contrapartidas', 'recursos proprios', 'o que e contrapartida'],
      html: function () {
        return '<p>É a parcela de recursos próprios do município na proposta, registrada na base. ' +
          'Aparece no cartão <em>Contrapartida municipal</em> e na ficha de cada proposta.</p>';
      }
    },
    {
      id: 'proponente',
      titulo: 'Proponente',
      chaves: ['proponente', 'proponentes', 'quem propoe', 'tomador'],
      html: function () {
        return '<p>É quem apresentou a proposta e toma o financiamento — no Avançar Cidades, a prefeitura.</p>';
      },
      sugestoes: ['Quais os maiores proponentes?']
    },
    {
      id: 'sobre',
      titulo: 'Sobre o assistente',
      chaves: ['quem e voce', 'o que voce e', 'voce usa ia', 'inteligencia artificial', 'como voce funciona',
               'o que voce sabe', 'voce erra', 'posso confiar', 'sobre o assistente'],
      html: function () {
        return '<p>Sou um assistente que roda <strong>só no seu navegador</strong>: não uso IA ' +
          'externa, não envio suas perguntas nem os dados para nenhum servidor e funciono offline.</p>' +
          '<p>Os números que cito são calculados na hora pelas <strong>mesmas funções</strong> que ' +
          'montam a tela, sobre o recorte que informo em cada resposta. Se eu não entender a ' +
          'pergunta, digo isso em vez de chutar.</p>';
      }
    }
  ];

  var ultimosFatos = null;

  /* ======================================================================
     7. INTENÇÕES DE DADOS
     ====================================================================== */

  // Palavras que citam um COMPONENTE do escopo. Componentes não são
  // quantidades: a resposta traz quantas propostas o citam e com que valor.
  var COMPONENTE_PALAVRAS = [
    ['pavimentacao', ['pavimentacao', 'pavimento', 'asfalto', 'recapeamento', 'recape', 'calcamento']],
    ['drenagem',     ['drenagem', 'aguas pluviais', 'pluvial']],
    ['sinalizacao',  ['sinalizacao']],
    ['iluminacao',   ['iluminacao']],
    ['estruturais',  ['obras estruturais', 'anel viario', 'duplicacao', 'duplicacoes', 'obras de arte', 'oae']],
    ['calcadas',     ['calcadas', 'calcada', 'acessibilidade']],
    ['ativa',        ['ciclovias', 'ciclovia', 'ciclofaixas', 'ciclofaixa', 'nao motorizado', 'transporte ativo']],
    ['coletivo',     ['transporte publico', 'transporte coletivo', 'onibus']],
    ['estudos',      ['estudos', 'estudo', 'projetos executivos', 'planos de mobilidade', 'plano de mobilidade']]
  ];

  function detectarEntregas(n) {
    var achadas = [], via = {};
    COMPONENTE_PALAVRAS.forEach(function (par) {
      var f = temAlgum(n, par[1]);
      if (f) {
        achadas.push(par[0]); via[par[0]] = f;
        par[1].forEach(function (p) { n = consumir(n, p); });
      }
    });
    return { chaves: achadas, via: via };
  }

  // Componentes cujas palavras também nomeiam uma tipologia: nenhum, porque
  // as frases de tipologia já saem do texto antes (ver extrairEntidades).
  var ENTREGA_SOBREPOSTA = [];

  // Frases em que o usuário pede a ficha de um empreendimento específico.
  var MARCADORES_FICHA = ['me fale sobre', 'fale sobre', 'me fale da', 'me fale do',
    'detalhes', 'detalhe da', 'detalhe do', 'ficha', 'informacoes sobre', 'informacoes da',
    'informacoes do', 'procure', 'procurar', 'busque', 'buscar', 'encontre', 'localize',
    'onde esta', 'o que entrega', 'me mostre', 'status da', 'status do',
    'sobre a proposta', 'sobre o empreendimento', 'dados da proposta', 'me explique a obra'];

  var MARCADORES_CONCEITO = ['por que', 'porque', 'o que e', 'o que significa', 'o que sao', 'defina', 'definicao',
    'explique o conceito', 'significado', 'diferenca', 'diferencas', 'o que quer dizer',
    'como e calculad', 'como e calculado', 'como e calculada', 'como funciona'];

  // Dimensões pelas quais se pode ordenar uma lista. As quatro primeiras
  // respondem "qual proposta/empreendimento/proponente", que é a pergunta mais
  // frequente de quem olha um número grande e quer saber de onde ele vem.
  var DIMENSOES = [
    ['proposta', ['proposta', 'propostas']],
    ['empreendimento', ['empreendimento', 'empreendimentos', 'obra', 'obras',
                        'intervencao', 'intervencoes']],
    ['proponente', ['proponente', 'proponentes', 'quem recebeu', 'beneficiario',
                    'beneficiarios', 'tomador', 'tomadores']],
    ['municipio', ['municipio', 'municipios', 'cidade', 'cidades']],
    ['uf', ['uf', 'ufs', 'estado', 'estados', 'unidade da federacao', 'unidades da federacao']],
    ['regiao', ['regiao', 'regioes']],
    ['ano', ['ano', 'anos']],
    ['tipologia', ['tipologia', 'tipologias', 'tipo', 'tipos', 'modo', 'modos']],
    ['situacao', ['situacao', 'situacoes', 'status']],
    ['execucao', ['estagio', 'estagios', 'andamento', 'execucao das obras']],
    ['porte', ['porte', 'portes', 'faixa', 'faixas', 'faixa de investimento']],
    ['fonte', ['fonte', 'fontes']],
    ['agente', ['agente', 'agentes', 'agente financeiro', 'agentes financeiros']]
  ];

  var NOME_DIMENSAO = {
    proposta: ['proposta', 'propostas'], empreendimento: ['empreendimento', 'empreendimentos'],
    proponente: ['proponente', 'proponentes'], municipio: ['município', 'municípios'],
    uf: ['UF', 'UFs'], regiao: ['região', 'regiões'], ano: ['ano', 'anos'],
    tipologia: ['tipologia', 'tipologias'], situacao: ['situação', 'situações'],
    execucao: ['estágio de execução', 'estágios de execução'],
    porte: ['porte', 'portes'], fonte: ['fonte de recursos', 'fontes de recursos'],
    agente: ['agente financeiro', 'agentes financeiros']
  };

  function dimensaoDoRanking(n, ents) {
    // Dimensão já fixada por um recorte citado não pode ser a do ranking
    // ("na região Nordeste" não pede ranking de regiões).
    var fixa = {};
    if (ents) {
      if (ents.ufs.length) { fixa.uf = true; fixa.regiao = true; }
      if (ents.regiao) fixa.regiao = true;
      if (ents.ano) fixa.ano = true;
      if (ents.tipologias.length) fixa.tipologia = true;
      if (ents.municipio) { fixa.municipio = true; fixa.uf = true; }
      if (ents.cenario) fixa.porte = true;
    }
    for (var i = 0; i < DIMENSOES.length; i++) {
      if (!fixa[DIMENSOES[i][0]] && temAlgum(n, DIMENSOES[i][1])) return DIMENSOES[i][0];
    }
    return null;
  }

  /** Dimensão de uma LISTAGEM: vale o substantivo que aparece primeiro na frase.
   *  Em "lista dos municípios com propostas contratadas" o objeto é município;
   *  "propostas" ali só qualifica. (No ranking vale a ordem de DIMENSOES.) */
  function dimensaoDaLista(n, ents) {
    var fixa = {};
    if (ents) {
      if (ents.ufs.length) { fixa.uf = true; fixa.regiao = true; }
      if (ents.regiao) fixa.regiao = true;
      if (ents.ano) fixa.ano = true;
      if (ents.tipologias.length) fixa.tipologia = true;
      if (ents.municipio) { fixa.municipio = true; fixa.uf = true; }
      if (ents.cenario) fixa.porte = true;
    }
    var melhor = null, pos = 1e9, t = ' ' + n + ' ';
    DIMENSOES.forEach(function (d) {
      if (fixa[d[0]]) return;
      d[1].forEach(function (f) {
        var i = t.indexOf(' ' + f + ' ');
        if (i >= 0 && i < pos) { pos = i; melhor = d[0]; }
      });
    });
    return melhor;
  }

  var VERBOS_DE_LISTA = /\b(lista|listas|liste|listar|listagem|relacao|relacione|relacionar|enumere|enumerar|apresente|apresentar|mostre|mostrar|exiba|exibir|quais|todos os|todas as|todo o|me de|me passe|me traga|traga|gostaria de ver|quero ver|preciso ver)\b/;

  /** O que está sendo comparado: valor em R$ (padrão) ou número de propostas.
   *  Devolve também o texto sem a expressão da métrica, para que o substantivo
   *  usado ali ("mais PROPOSTAS") não seja confundido com a dimensão. */
  var EXPRESSAO_CONTAGEM =
    /\b(mais|maior|maiores|menos|menor|menores|numero|quantidade|total)\s+(de\s+|em\s+)?(propostas|proposta|contratos|contrato|obras|empreendimentos)\b/;

  function metricaDoRanking(n) {
    var m = n.match(EXPRESSAO_CONTAGEM);
    if (!m) return { metrica: 'valor', texto: n };
    var semMetrica = n.replace(m[0], ' ' + m[1] + ' ');
    // Se o substantivo contado era a única coisa citada, ele é a DIMENSÃO da
    // lista ("as maiores propostas"), não a métrica. Só há contagem quando
    // sobra outra dimensão no texto ("qual UF tem mais propostas").
    if (!dimensaoDoRanking(semMetrica, null)) return { metrica: 'valor', texto: n };
    return { metrica: 'propostas', texto: semMetrica };
  }

  /* ---------------------------- respostas de dados ------------------------ */

  function respostaResumo(ents) {
    var esc = resolverEscopo(ents), c = calcular(esc);
    var ef = c.ef;
    var conv = c.totSel.valor ? c.totCon.valor / c.totSel.valor : 0;
    var rotuloVisao = esc.f.visao === 'selecionado' ? 'selecionado' : 'contratado';
    var top = c.modos.slice(0, 3);
    var soma = Util.soma(c.modos, function (m) { return m.valor; });
    var fatos = {
      tipo: 'resumo', filtros: esc.f, municipio: esc.municipio,
      valor: c.tot.valor, propostas: c.tot.propostas, municipios: c.tot.municipios,
      ufs: c.tot.ufs, selecionado: c.totSel.valor, contratado: c.totCon.valor,
      propostasSel: c.totSel.propostas, propostasCon: c.totCon.propostas,
      conversao: conv, desembolsado: ef.desembolsado, percentualDesembolsado: ef.percentual,
      contrapartida: c.tot.contrapartida
    };
    var html = descreverRecorte(esc) + lista([
      '<strong>Investimento ' + rotuloVisao + ':</strong> ' + F.moedaCurta(c.tot.valor) +
        ' em ' + plural(c.tot.propostas, 'proposta', 'propostas') + '.',
      '<strong>Conversão em contratação:</strong> ' + F.razao(c.totCon.valor, c.totSel.valor, 1) +
        ' (' + F.moedaCurta(c.totCon.valor) + ' contratados de ' + F.moedaCurta(c.totSel.valor) +
        ' selecionados; ' + F.inteiro(c.totCon.propostas) + ' de ' + F.inteiro(c.totSel.propostas) +
        ' propostas).',
      '<strong>Desembolsado:</strong> ' + F.moedaCurta(ef.desembolsado) + ' (' +
        F.percentual(ef.percentual, 1) + ' do contratado); a desembolsar ' + F.moedaCurta(ef.aDesembolsar) + '.',
      '<strong>Contrapartida municipal:</strong> ' + F.moedaCurta(c.tot.contrapartida || 0) + '.',
      '<strong>Alcance:</strong> ' + plural(c.tot.municipios, 'município', 'municípios') + ' em ' +
        plural(c.tot.ufs, 'UF', 'UFs') + '.'
    ]);
    if (top.length && soma) {
      html += '<p>Maiores tipologias em valor: ' + top.map(function (m) {
        return '<strong>' + escHtml(m.chave) + '</strong> (' + F.percentual(m.valor / soma, 0) + ')';
      }).join(', ') + '.</p>';
    }
    return {
      html: html, fatos: fatos,
      acoes: acoesDoEscopo(esc, c),
      sugestoes: ['Qual UF recebeu mais investimento?', 'De onde vem este número?']
    };
  }

  function acoesDoEscopo(esc, c, extra) {
    var a = [];
    if (esc.municipio) {
      a.push({ rotulo: 'Ver propostas de ' + esc.municipio, tipo: 'propostas', esc: esc,
               dica: 'O painel não filtra município: aplica a UF e abre a lista.' });
    } else if (!esc.daTela) {
      a.push({ rotulo: 'Aplicar este recorte no painel', tipo: 'aplicar', esc: esc });
    }
    if (!esc.municipio) a.push({ rotulo: 'Ver propostas desta seleção', tipo: 'propostas', esc: esc });
    return a.concat(extra || []);
  }

  function respostaValor(ents) {
    var itens = expandirEscopos(ents);
    var linhas = [], fatosItens = [], totS = 0, totC = 0, propS = 0, propC = 0, escPrimeiro = null;
    itens.forEach(function (it) {
      var c = calcular(it.esc);
      if (!escPrimeiro) escPrimeiro = it.esc;
      var vv = it.esc.f.visao;
      var destaque = vv === 'selecionado'
        ? { s: true } : { c: true };
      var txt = (it.rotulo ? '<strong>' + escHtml(it.rotulo) + '</strong> — ' : '') +
        (ents.visao
          ? '<strong>' + (vv === 'selecionado' ? 'Selecionado' : 'Contratado') + ': ' +
            F.moedaCurta(c.tot.valor) + '</strong> em ' + plural(c.tot.propostas, 'proposta', 'propostas')
          : 'Selecionado: <strong>' + F.moedaCurta(c.totSel.valor) + '</strong> (' +
            plural(c.totSel.propostas, 'proposta', 'propostas') + ') · Contratado: <strong>' +
            F.moedaCurta(c.totCon.valor) + '</strong> (' +
            plural(c.totCon.propostas, 'proposta', 'propostas') + ')');
      linhas.push(txt);
      totS += c.totSel.valor; totC += c.totCon.valor;
      propS += c.totSel.propostas; propC += c.totCon.propostas;
      fatosItens.push({ rotulo: it.rotulo, filtros: it.esc.f, municipio: it.esc.municipio,
        valor: c.tot.valor, propostas: c.tot.propostas,
        selecionado: c.totSel.valor, contratado: c.totCon.valor,
        propostasSel: c.totSel.propostas, propostasCon: c.totCon.propostas });
    });
    var esc1 = itens[0].esc, c1 = calcular(esc1);
    var html = descreverRecorte(esc1, false, multiDe(itens, ents)) + lista(linhas);
    if (itens.length > 1) {
      html += '<p>Total dos itens citados: Selecionado <strong>' + F.moedaCurta(totS) +
        '</strong> · Contratado <strong>' + F.moedaCurta(totC) + '</strong>.</p>';
    }
    // Composição por tipologia (só quando o recorte é único e não fixa a tipologia)
    if (itens.length === 1 && esc1.f.modo === 'todos' && c1.modos.length) {
      var soma = Util.soma(c1.modos, function (m) { return m.valor; });
      if (soma > 0 && c1.modos.length > 1) {
        html += '<p>Como se divide (visão ' + (esc1.f.visao === 'selecionado' ? 'Selecionado' : 'Contratado') +
          '):</p>' + lista(c1.modos.slice(0, 5).map(function (m) {
            return escHtml(m.chave) + ': <strong>' + F.moedaCurta(m.valor) + '</strong> (' +
              F.percentual(m.valor / soma, 0) + ')';
          }));
      }
    }
    return {
      html: html,
      fatos: { tipo: 'valor', itens: fatosItens, selecionado: totS, contratado: totC },
      acoes: acoesDoEscopo(esc1, c1),
      sugestoes: ['Qual a conversão em contratação?', 'Qual UF recebeu mais investimento?']
    };
  }

  function respostaContagem(ents, n) {
    var itens = expandirEscopos(ents), linhas = [], fatosItens = [];
    itens.forEach(function (it) {
      var c = calcular(it.esc);
      var rotulo = it.rotulo ? '<strong>' + escHtml(it.rotulo) + '</strong> — ' : '';
      linhas.push(rotulo + plural(c.tot.propostas, 'proposta', 'propostas') + ' · ' +
        plural(c.tot.municipios, 'município', 'municípios') + ' · ' + plural(c.tot.ufs, 'UF', 'UFs'));
      fatosItens.push({ rotulo: it.rotulo, filtros: it.esc.f, municipio: it.esc.municipio,
        propostas: c.tot.propostas, municipios: c.tot.municipios, ufs: c.tot.ufs,
        propostasSel: c.totSel.propostas, propostasCon: c.totCon.propostas });
    });
    var esc1 = itens[0].esc, c1 = calcular(esc1);
    var html = descreverRecorte(esc1, false, multiDe(itens, ents)) + lista(linhas) +
      '<p>Entre as propostas selecionadas (' + F.inteiro(c1.totSel.propostas) + '), ' +
      F.inteiro(c1.totCon.propostas) + ' já estão contratadas.</p>';
    return {
      html: html, fatos: { tipo: 'contagem', itens: fatosItens },
      acoes: acoesDoEscopo(esc1, c1),
      sugestoes: ['Qual a conversão em contratação?']
    };
  }

  function respostaEntrega(ents, chavesEntrega) {
    var itens = expandirEscopos(ents);
    var esc1 = itens[0].esc, c1 = calcular(esc1);
    var html = descreverRecorte(esc1, false, multiDe(itens, ents));
    var fatos = [], acoes = [];
    var rotVisao = esc1.f.visao === 'selecionado' ? 'apoio selecionado' : 'valor contratado';
    chavesEntrega.forEach(function (chave) {
      var rot = rotuloComponente(chave), fatosChave = [];
      if (itens.length > 1) {
        html += '<p><strong>' + escHtml(rot) + '</strong></p>' + lista(itens.map(function (it) {
          var it2 = itemComponente(calcular(it.esc), chave);
          fatosChave.push({ rotulo: it.rotulo, filtros: it.esc.f, municipio: it.esc.municipio, propostas: it2.propostas, valor: it2.valor });
          return escHtml(it.rotulo) + ': <strong>' + plural(it2.propostas, 'proposta', 'propostas') +
            '</strong> · ' + F.moedaCurta(it2.valor);
        }));
      } else {
        var item = itemComponente(c1, chave);
        fatosChave.push({ filtros: esc1.f, municipio: esc1.municipio, propostas: item.propostas, valor: item.valor, desembolsado: item.desembolsado });
        html += '<p><strong>' + escHtml(rot) + '</strong>: citado em <strong>' +
          plural(item.propostas, 'proposta', 'propostas') + '</strong>, que somam <strong>' +
          F.moedaCurta(item.valor) + '</strong> de ' + rotVisao + ' (desembolsado ' +
          F.moedaCurta(item.desembolsado || 0) + ').</p>';
        var regs = c1.universo.filter(function (r) { return temComponente(r, chave); })
          .sort(function (a, b) { return PG.Regras.valorDe(b, esc1.f.visao) - PG.Regras.valorDe(a, esc1.f.visao); });
        if (regs.length) {
          html += '<p>' + (regs.length > 5 ? 'As maiores:' : 'Quais são:') + '</p>' +
            lista(regs.slice(0, 5).map(function (r) {
              return escHtml(F.resumirTexto(r.empreendimento || '—', 64)) + ' <span class="assistente__suave">(' +
                escHtml(r.municipio || '—') + '/' + escHtml(r.uf || '—') + ' · ' + ident(r) + ')</span>: <strong>' +
                F.moedaCurta(PG.Regras.valorDe(r, esc1.f.visao)) + '</strong>';
            })) + (regs.length > 5 ? '<p class="assistente__suave">e mais ' + F.inteiro(regs.length - 5) +
              ' (a lista completa abre no botão abaixo).</p>' : '');
        } else {
          html += '<p>Nenhuma proposta deste recorte cita esse componente.</p>';
        }
      }
      fatos.push({ chave: chave, rotulo: rot, itens: fatosChave });
    });
    html += '<p class="assistente__suave">Componentes são os escopos citados no nome ou na descrição ' +
      'da proposta. Uma proposta conta em todos os componentes que cita, com o valor integral: ' +
      'os componentes não se somam. A base não traz quantidades (km, m²).</p>';
    if (itens.length === 1 && fatos.length && fatos[0].itens[0].propostas > 0) {
      acoes.push({ rotulo: 'Ver as propostas no painel', tipo: 'entrega', esc: esc1,
                   rotuloEntrega: rotuloComponente(chavesEntrega[0]) });
      acoes.push({ rotulo: 'Ver propostas desta seleção', tipo: 'propostas', esc: esc1 });
    }
    return {
      html: html, fatos: { tipo: 'componente', itens: fatos }, acoes: acoes,
      sugestoes: ['O que são componentes?', 'Como conferir um número?']
    };
  }

  /** Execução financeira do recorte: contratado, desembolsado e a desembolsar. */
  function respostaDesembolso(ents) {
    var esc = resolverEscopo(ents), c = calcular(esc), ef = c.ef;
    var html = descreverRecorte(esc, true) + lista([
      '<strong>Contratado:</strong> ' + F.moedaCurta(ef.contratado) + ' em ' +
        plural(ef.propostas, 'contrato', 'contratos') + '.',
      '<strong>Desembolsado:</strong> ' + F.moedaCurta(ef.desembolsado) + ' — ' +
        F.percentual(ef.percentual, 1) + ' do contratado.',
      '<strong>A desembolsar:</strong> ' + F.moedaCurta(ef.aDesembolsar) + '.',
      plural(ef.semDesembolso, 'contrato ainda sem desembolso', 'contratos ainda sem desembolso') +
        (ef.integral ? '; ' + plural(ef.integral, 'com desembolso integral', 'com desembolso integral') : '') + '.'
    ]);
    return {
      html: html,
      fatos: { tipo: 'desembolso', filtros: esc.f, municipio: esc.municipio, contratado: ef.contratado,
               desembolsado: ef.desembolsado, aDesembolsar: ef.aDesembolsar, percentual: ef.percentual,
               contratos: ef.propostas },
      acoes: acoesDoEscopo(esc, c, [{ rotulo: 'Ir a “Execução financeira”', tipo: 'bloco', titulo: 'Execução financeira' }]),
      sugestoes: ['O que é desembolso?', 'Qual UF recebeu mais investimento?']
    };
  }

  /** Agrupa o universo por proposta usando a MESMA função da tabela "Propostas
   *  desta seleção" (painel.js) — assim a lista do assistente e a da tela são
   *  sempre a mesma lista. Sem o painel carregado, cai num agrupamento
   *  equivalente, com a mesma chave. */
  function gruposDeProposta(universo, filtros) {
    if (PG.Painel && PG.Painel.agregarPropostasSelecao) {
      return PG.Painel.agregarPropostasSelecao(universo, filtros);
    }
    var mapa = {}, ordem = [];
    universo.forEach(function (r) {
      var k = (r.proposta && r.proposta !== 's/n')
        ? r.proposta : [r.uf, r.municipio, r.empreendimento].join('|');
      if (!mapa[k]) {
        mapa[k] = { chave: k, proposta: r.proposta, uf: r.uf, municipio: r.municipio,
                    proponente: r.proponente, empreendimento: r.empreendimento,
                    tipologia: r.tipologia, linhas: [],
                    situacao: r.situacao, valor: 0 };
        ordem.push(k);
      }
      var g = mapa[k];
      g.linhas.push(r.id);
      g.valor += PG.Regras.valorDe(r, filtros.visao) || 0;
    });
    return ordem.map(function (k) { return mapa[k]; });
  }

  var CHAVE_DIMENSAO = {
    uf: function (r) { return r.uf; },
    regiao: function (r) { return r.regiao; },
    ano: function (r) { return r.rotuloAno; },
    tipologia: function (r) { return PG.Dados.chaveModoOuCategoria(r); },
    municipio: function (r) { return r.municipio + ' (' + r.uf + ')'; },
    empreendimento: function (r) { return r.empreendimento || '—'; },
    proponente: function (r) { return (r.proponente || 'Não informado') + ' (' + r.uf + ')'; },
    situacao: function (r) { return r.situacao || 'Não informada'; },
    execucao: function (r) { return r.execucao || 'Não informado'; },
    porte: function (r) { return r.faixa || 'Não informado'; },
    fonte: function (r) { return r.fonte === 'OGU' ? 'OGU' : 'Financiamento (FGTS)'; },
    agente: function (r) {
      var a = (r.agente || 'Não informado').toUpperCase();
      if (a.indexOf('CAIXA') >= 0) return 'CAIXA';
      if (a.indexOf('BRDE') >= 0 || a.indexOf('BDRE') >= 0) return 'BRDE';
      if (a.indexOf('FOMENTO') >= 0) return 'Fomento Paraná';
      return 'Outros';
    }
  };

  /** Linhas do ranking: cada uma com rótulo, valor e uma legenda de contexto
   *  (município/UF e identificação da proposta) que permite achar o registro. */
  function linhasDoRanking(c, dim, metrica, entregaChave) {
    var visao = c.f.visao, U = c.universo, linhas;
    if (entregaChave) {
      U = U.filter(function (r) { return temComponente(r, entregaChave); });
      if (metrica === 'entrega') metrica = 'valor';
      entregaChave = null;
    }

    if (dim === 'proposta') {
      linhas = gruposDeProposta(U, c.f).map(function (g) {
        var valor;
        if (metrica === 'propostas') valor = 1;
        else valor = g.valor;
        return {
          chave: F.resumirTexto(g.empreendimento || '—', 70), id: g.chave, valor: valor,
          contexto: (g.municipio || '—') + '/' + (g.uf || '—') + ' · ' +
            ((g.proposta && g.proposta !== 's/n') ? 'proposta ' + g.proposta : 'linha ' + g.linhas[0]) +
            (g.situacao ? ' · ' + g.situacao : '')
        };
      });
    } else {
      var grupos = {}, ordem = [], chaveDim = CHAVE_DIMENSAO[dim];
      U.forEach(function (r) {
        var k = chaveDim(r);
        if (!grupos[k]) { grupos[k] = []; ordem.push(k); }
        grupos[k].push(r);
      });
      linhas = ordem.map(function (k) {
        var lista = grupos[k], valor, contexto = null;
        if (metrica === 'propostas') {
          valor = gruposDeProposta(lista, c.f).length;
        } else {
          valor = Util.soma(lista, function (r) { return PG.Regras.valorDe(r, visao); });
        }
        if (dim === 'empreendimento') {
          contexto = (lista[0].municipio || '—') + '/' + (lista[0].uf || '—') +
            ' · ' + plural(gruposDeProposta(lista, c.f).length, 'proposta', 'propostas');
        }
        return { chave: dim === 'empreendimento' ? F.resumirTexto(k, 70) : k, id: k,
                 valor: valor, contexto: contexto };
      });
    }
    return linhas.filter(function (l) { return l.valor > 0; });
  }

  function respostaRanking(ents, n, entregaChave, metrica) {
    var m = metricaDoRanking(ents.restante);
    metrica = metrica || (entregaChave ? 'entrega' : m.metrica);
    var dim = dimensaoDoRanking(m.texto, ents);
    var pedeMenor = temAlgum(n, ['menor', 'menores', 'ultimo', 'ultimos', 'menos']);
    var padrao = false;
    if (!dim) { dim = 'uf'; padrao = true; }
    // Contar propostas por proposta não diz nada: nesse caso vale o valor.
    if (dim === 'proposta' && metrica === 'propostas') metrica = 'valor';

    // Quando a dimensão do ranking já está fixada no recorte, ignora o filtro dela.
    var entsR = {};
    Object.keys(ents).forEach(function (k) { entsR[k] = ents[k]; });
    if (dim === 'uf') { entsR.ufs = []; }
    if (dim === 'regiao') { entsR.regiao = null; entsR.ufs = []; }
    if (dim === 'ano') { entsR.ano = null; }
    if (dim === 'tipologia') { entsR.tipologias = []; }
    if (dim === 'municipio') { entsR.municipio = null; }
    var esc = resolverEscopo(entsR), c = calcular(esc);

    var metricaRotulo, fmt, d = null;
    if (entregaChave) {
      d = { rotulo: rotuloComponente(entregaChave) };
      metricaRotulo = 'Investimento ' + (esc.f.visao === 'selecionado' ? 'selecionado' : 'contratado') +
        ' em propostas que citam ' + d.rotulo.toLowerCase();
      fmt = F.moedaCurta;
    } else if (metrica === 'propostas') {
      metricaRotulo = 'Número de propostas';
      fmt = function (v) { return plural(v, 'proposta', 'propostas'); };
    } else {
      metricaRotulo = 'Investimento ' + (esc.f.visao === 'selecionado' ? 'selecionado' : 'contratado');
      fmt = F.moedaCurta;
    }

    var linhas = linhasDoRanking(c, dim, metrica, entregaChave);
    linhas.sort(function (a, b) { return pedeMenor ? a.valor - b.valor : b.valor - a.valor; });
    var total = Util.soma(linhas, function (l) { return l.valor; });
    var pedeUm = /\b(qual|quem)\b/.test(n) && !temAlgum(n, ['top', 'ranking', 'principais', 'maiores', 'menores']);
    var quantos = pedeUm ? 3 : 5;
    var pedidoExplicito = n.match(/\b(\d{1,2})\s+(maiores|menores|principais|primeiras|primeiros)\b/);
    if (pedidoExplicito) quantos = Math.min(15, Math.max(1, parseInt(pedidoExplicito[1], 10)));
    var nome = NOME_DIMENSAO[dim] || [dim, dim + 's'];

    var html = descreverRecorte(esc);
    if (!linhas.length) {
      html += '<p>Não há dados para esse recorte.</p>';
    } else {
      html += '<p><strong>' + (pedeMenor ? 'Menores ' : 'Maiores ') + nome[1] +
        '</strong> — ' + escHtml(metricaRotulo) + ':</p>' +
        '<ol class="assistente__lista">' + linhas.slice(0, quantos).map(function (l) {
          return '<li>' + escHtml(l.chave) + ': <strong>' + fmt(l.valor) + '</strong>' +
            (total && metrica !== 'propostas'
              ? ' <span class="assistente__suave">(' + F.percentual(l.valor / total, 1) + ')</span>' : '') +
            (l.contexto ? '<br><span class="assistente__suave">' + escHtml(l.contexto) + '</span>' : '') +
            '</li>';
        }).join('') + '</ol>';
      if (linhas.length > quantos) {
        html += '<p class="assistente__suave">Há mais ' + F.inteiro(linhas.length - quantos) +
          ' ' + nome[1] + ' na lista; o total do recorte é ' + fmt(total) + '.</p>';
      }
      if (dim === 'proposta' || dim === 'empreendimento') {
        html += '<p class="assistente__suave">' +
          (dim === 'proposta'
            ? 'Uma linha por proposta, como em “Propostas desta seleção”. Um empreendimento ' +
              'com mais de uma proposta aparece uma vez para cada uma.'
            : 'Valor somado de todas as propostas do mesmo empreendimento.') +
          ' Pergunte por um deles pelo nome ou pelo número da proposta para ver a ficha completa.</p>';
      }
    }
    if (padrao) {
      html += '<p class="assistente__suave">Ordenei por UF. Para outra lista, pergunte por ' +
        'proposta, empreendimento, proponente, município, região, ano, tipologia, porte, situação ou agente.</p>';
    }
    return {
      html: html,
      fatos: { tipo: 'ranking', dimensao: dim, metrica: metrica, filtros: esc.f,
               municipio: esc.municipio, entrega: entregaChave || null,
               linhas: linhas.slice(0, quantos), total: total, menor: pedeMenor },
      acoes: acoesDoEscopo(esc, c),
      sugestoes: dim === 'proposta' || dim === 'empreendimento'
        ? ['Quais os maiores proponentes?', 'Qual UF recebeu mais investimento?']
        : ['Qual a proposta de maior investimento?', 'Quanto foi para qualificação viária?']
    };
  }

  /** Lista COMPLETA de uma dimensão ("liste os municípios com propostas
   *  contratadas"): todos os itens do recorte, do maior valor ao menor, cada um
   *  com valor e número de propostas, e o total conferível com o painel. */
  function respostaListagem(ents, n, entregaChave, dimForcada) {
    var dim = dimForcada || dimensaoDaLista(n, ents);
    var entsR = {};
    Object.keys(ents).forEach(function (k) { entsR[k] = ents[k]; });
    if (dim === 'uf') { entsR.ufs = []; }
    if (dim === 'regiao') { entsR.regiao = null; entsR.ufs = []; }
    if (dim === 'ano') { entsR.ano = null; }
    if (dim === 'tipologia') { entsR.tipologias = []; }
    if (dim === 'municipio') { entsR.municipio = null; }
    var esc = resolverEscopo(entsR), c = calcular(esc);
    var nome = NOME_DIMENSAO[dim] || [dim, dim + 's'];
    var d = null, fmt = F.moedaCurta, rotuloMetrica;
    if (entregaChave) {
      d = { rotulo: rotuloComponente(entregaChave) };
      rotuloMetrica = 'investimento ' + (esc.f.visao === 'selecionado' ? 'selecionado' : 'contratado');
    } else {
      rotuloMetrica = 'investimento ' + (esc.f.visao === 'selecionado' ? 'selecionado' : 'contratado');
    }
    var linhas = linhasDoRanking(c, dim, entregaChave ? 'entrega' : 'valor', entregaChave);
    var contagem = {};
    linhasDoRanking(c, dim, 'propostas', entregaChave).forEach(function (l) { contagem[l.id] = l.valor; });
    // Sem métrica de valor (dim 'proposta' sem valor), o item continua listado.
    linhas.sort(function (a, b) { return b.valor - a.valor; });
    var total = Util.soma(linhas, function (l) { return l.valor; });
    var html = descreverRecorte(esc);
    if (!linhas.length) {
      html += '<p>Não há ' + nome[1] + ' nesse recorte.</p>';
    } else {
      html += '<p><strong>' + plural(linhas.length, nome[0], nome[1]) + '</strong>' +
        (esc.f.visao === 'selecionado' ? ' com propostas selecionadas' : ' com propostas contratadas') +
        (entregaChave ? ' que citam ' + escHtml(d.rotulo.toLowerCase()) : '') +
        ' — ordenados por ' + escHtml(rotuloMetrica) + ':</p>' +
        '<ol class="assistente__lista assistente__lista--rolavel">' + linhas.map(function (l) {
          var np = contagem[l.id];
          return '<li>' + escHtml(l.chave) + ': <strong>' + fmt(l.valor) + '</strong>' +
            (np && dim !== 'proposta' && dim !== 'empreendimento' ? ' <span class="assistente__suave">· ' +
              plural(np, 'proposta', 'propostas') + '</span>' : '') +
            (l.contexto ? '<br><span class="assistente__suave">' + escHtml(l.contexto) + '</span>' : '') +
            '</li>';
        }).join('') + '</ol>' +
        '<p class="assistente__suave">Total da lista: ' + fmt(total) +
        (entregaChave ? '' : ' — o mesmo valor do painel para este recorte') + '.</p>';
    }
    return {
      html: html,
      fatos: { tipo: 'listagem', dimensao: dim, filtros: esc.f, municipio: esc.municipio,
               entrega: entregaChave || null, itens: linhas.length, total: total,
               linhas: linhas.map(function (l) { return { chave: l.chave, valor: l.valor }; }) },
      acoes: acoesDoEscopo(esc, c),
      sugestoes: dim === 'municipio'
        ? ['Quais os maiores municípios?', 'Quais os proponentes?']
        : ['Quais os municípios?', 'Qual a conversão em contratação?']
    };
  }

  function respostaFunil(ents) {
    var esc = resolverEscopo(ents), c = calcular(esc);
    // O funil do painel é calculado sobre o recorte (independe da visão).
    var fun = esc.municipio ? null : c.r.funil;
    if (!fun) {
      // Município: refaz as três etapas com as mesmas regras.
      var sel = c.sel, con = c.con;
      var desemb = con.filter(function (r) { return (r.valorLiberado || 0) > 0; });
      fun = {
        etapas: [
          { nome: 'Selecionadas', quantidade: sel.length, valor: Util.soma(sel, function (r) { return PG.Regras.valorDe(r, 'selecionado'); }) },
          { nome: 'Contratadas', quantidade: con.length, valor: Util.soma(con, function (r) { return r.valorContratado; }) },
          { nome: 'Desembolsado', quantidade: desemb.length, valor: Util.soma(desemb, function (r) { return r.valorLiberado; }) }
        ],
        composicao: []
      };
      fun.etapas.forEach(function (e, i) {
        e.conversao = i === 0 ? null : (fun.etapas[i - 1].valor ? e.valor / fun.etapas[i - 1].valor : 0);
      });
    }
    var comp = c.r.funil.composicao;
    var aContratar = esc.municipio ? c.recorte.filter(function (r) { return r.etapa === 'aContratar'; }) : null;
    var linhas = fun.etapas.map(function (e) {
      return '<strong>' + esc2(e.nome) + ':</strong> ' + F.moedaCurta(e.valor) + ' em ' +
        plural(e.quantidade, 'proposta', 'propostas') +
        (e.conversao === null ? '' : ' — ' + F.percentual(e.conversao, 1) + ' da etapa anterior (em valor)');
    });
    var html = descreverRecorte(esc, true) + lista(linhas);
    var faltaConverter = fun.etapas[0].valor - fun.etapas[1].valor;
    html += '<p>Ainda falta contratar <strong>' + F.moedaCurta(faltaConverter) + '</strong> do que foi selecionado.</p>';
    return {
      html: html,
      fatos: { tipo: 'funil', filtros: esc.f, municipio: esc.municipio,
        etapas: fun.etapas.map(function (e) { return { nome: e.nome, quantidade: e.quantidade, valor: e.valor, conversao: e.conversao }; }),
        faltaConverter: faltaConverter },
      acoes: acoesDoEscopo(esc, c, [{ rotulo: 'Ir ao funil', tipo: 'bloco', titulo: 'Funil de conversão' }]),
      sugestoes: ['O que é conversão?', 'O que é Selecionado e Contratado?']
    };
  }

  /* ======================================================================
     7b. FICHA DE UMA PROPOSTA OU EMPREENDIMENTO
     ----------------------------------------------------------------------
     Localiza um registro pelo número da proposta, pelo contrato,
     pela linha da base ou pelo nome do empreendimento, e devolve
     tudo o que a base tem sobre ele. Diferente das outras respostas, esta
     NÃO depende dos filtros da tela: é uma consulta à base inteira — inclusive
     a propostas que não entram nos números (habilitadas), o que responde
     "por que esta proposta não aparece no painel?".
     ====================================================================== */

  // Palavras que não distinguem um empreendimento de outro (artigos, termos da
  // pergunta). O peso das demais é calculado a partir da própria base: quanto
  // mais rara a palavra entre os nomes, mais ela identifica um empreendimento.
  var PALAVRAS_VAZIAS = ('para pelo pela pelos pelas dos das com sem entre sobre qual quais quanto ' +
    'quantos quantas quando onde como esse essa este esta isso aquele aquela mais menos muito ' +
    'fale falar conte detalhe detalhes informacao informacoes ficha dados sobre procure procurar ' +
    'busque buscar encontre encontrar localize localizar mostre mostrar quero saber status ' +
    'proposta propostas empreendimento empreendimentos obra obras projeto projetos valor valores ' +
    'investimento investimentos situacao numero linha base painel entrega entregas que uma esse').split(' ');

  var indiceNomes = null;

  function indice() {
    if (indiceNomes) return indiceNomes;
    var regs = PG.Dados.registros || [];
    var freq = {}, nomes = {};
    regs.forEach(function (r) {
      var nome = norm(r.empreendimento || '');
      if (nomes[nome]) return;
      nomes[nome] = 1;
      var vistos = {};
      nome.split(' ').forEach(function (t) {
        if (t.length >= 4 && !vistos[t]) { vistos[t] = 1; freq[t] = (freq[t] || 0) + 1; }
      });
    });
    indiceNomes = { freq: freq, total: Object.keys(nomes).length || 1 };
    return indiceNomes;
  }

  /** Peso de uma palavra como identificadora: 1 se aparece em poucos nomes,
   *  0,4 se em vários, 0 se é comum a quase todos. */
  function peso(t) {
    var ix = indice(), f = ix.freq[t] || 0;
    if (!f) return 0;
    var p = f / ix.total;
    return p <= 0.08 ? 1 : (p <= 0.35 ? 0.4 : 0);
  }

  function numerosDoTexto(original) {
    return (String(original).match(/\d[\d./-]*\d|\b\d+\b/g) || []).map(function (t) {
      return t.replace(/[.\-]$/, '');
    });
  }

  function identificadores(r) {
    var ids = [];
    // Algumas células da planilha trazem mais de um valor (quebra de linha
    // dentro da célula): cada pedaço também identifica o registro.
    function acrescentar(valor) {
      var t = String(valor == null ? '' : valor).trim();
      if (!t) return;
      ids.push(t);
      if (/\s/.test(t)) {
        t.split(/\s+/).forEach(function (parte) {
          if (parte.length >= 4 && ids.indexOf(parte) < 0) ids.push(parte);
        });
      }
    }
    if (r.proposta && r.proposta !== 's/n') acrescentar(r.proposta);
    if (r.contrato) acrescentar(r.contrato);
    return ids;
  }

  /** Procura um empreendimento/proposta. Devolve null, um achado único
   *  ({ registros, via }) ou uma lista de candidatos para o usuário escolher. */
  function acharRegistro(original, n, opcoes) {
    opcoes = opcoes || {};
    var regs = PG.Dados.registros || [];
    var numeros = numerosDoTexto(original);

    // --- 1. Por número (sinal forte: proposta ou contrato) ----
    if (numeros.length) {
      var porNumero = [], via = null;
      regs.forEach(function (r) {
        var ids = identificadores(r);
        numeros.forEach(function (t) {
          if (ids.indexOf(t) >= 0) { porNumero.push(r); via = 'número ' + t; }
        });
      });
      if (!porNumero.length) {
        // "proposta 8654" para uma proposta registrada como "8654/2024"
        regs.forEach(function (r) {
          var base = String(r.proposta || '').split('/')[0].trim();
          if (base.length >= 4 && numeros.indexOf(base) >= 0) {
            porNumero.push(r); via = 'número ' + base;
          }
        });
      }
      // "linha 21 da base" é a linha da planilha; "linha 7 Rubi" é o nome de um
      // empreendimento — por isso exige-se a palavra "base" junto.
      var linhaDaBase = n.match(/\blinha\s+(\d+)\b/);
      if (!porNumero.length && linhaDaBase && /\bbase\b/.test(n)) {
        regs.forEach(function (r) {
          if (String(r.id) === linhaDaBase[1]) { porNumero.push(r); via = 'linha ' + r.id + ' da base'; }
        });
      }
      if (porNumero.length) {
        // O número achou UMA proposta, mas a ficha mostra o empreendimento
        // inteiro: é nele que estão as entregas, e o valor só fecha somando
        // todas as propostas que o compõem.
        var alvoNum = porNumero[0];
        return {
          registros: regs.filter(function (r) {
            return norm(r.empreendimento || '') === norm(alvoNum.empreendimento || '') &&
              r.uf === alvoNum.uf;
          }),
          via: via, exato: true
        };
      }
    }

    // --- 2. Por nome do empreendimento -----------------------------------
    // Só quando quem chamou pediu: um nome parcial é um palpite, e um palpite
    // não pode atropelar uma pergunta que tem resposta exata.
    if (opcoes.somenteNumero) return null;
    var tokens = {}, texto = norm(original);
    texto.split(' ').forEach(function (t) {
      if (t.length >= 4 && PALAVRAS_VAZIAS.indexOf(t) < 0) tokens[t] = 1;
    });
    var listaTokens = Object.keys(tokens);
    if (!listaTokens.length) return null;

    var porNome = {};
    regs.forEach(function (r) {
      var nome = norm(r.empreendimento || '');
      if (!nome) return;
      var pontos = 0;
      listaTokens.forEach(function (t) { if ((' ' + nome + ' ').indexOf(' ' + t) >= 0) pontos += peso(t); });
      if (norm(r.municipio || '') && texto.indexOf(norm(r.municipio).split(',')[0]) >= 0) pontos += 0.5;
      if (pontos <= 0) return;
      var chave = nome + '|' + r.uf;
      if (!porNome[chave] || porNome[chave].pontos < pontos) {
        porNome[chave] = { pontos: pontos, registro: r, chave: chave };
      }
    });

    var candidatos = Object.keys(porNome).map(function (k) { return porNome[k]; })
      .sort(function (a, b) { return b.pontos - a.pontos; });
    if (!candidatos.length) return null;

    var minimo = opcoes.minimo || 2.4;
    if (candidatos[0].pontos < minimo) return null;
    var segundo = candidatos[1] ? candidatos[1].pontos : 0;
    if (segundo && candidatos[0].pontos - segundo < 0.5) {
      return { candidatos: candidatos.slice(0, 4), exato: false };
    }
    var alvo = candidatos[0].registro;
    return {
      registros: regs.filter(function (r) {
        return norm(r.empreendimento || '') === norm(alvo.empreendimento || '') && r.uf === alvo.uf;
      }),
      via: 'nome do empreendimento', exato: false
    };
  }

  var ETAPA_NO_UNIVERSO = { contratado: 1, aContratar: 1, desistencia: 1 };

  function respostaFicha(achado) {
    if (achado.candidatos) {
      return {
        html: '<p>Encontrei mais de um empreendimento parecido. Qual deles?</p>' +
          lista(achado.candidatos.map(function (c) {
            return escHtml(F.resumirTexto(c.registro.empreendimento, 90)) +
              ' <span class="assistente__suave">(' + escHtml(c.registro.municipio || '—') + '/' +
              escHtml(c.registro.uf || '—') + ')</span>';
          })),
        fatos: { tipo: 'ficha', ambiguo: true,
                 candidatos: achado.candidatos.map(function (c) { return c.registro.empreendimento; }) },
        acoes: [],
        sugestoes: achado.candidatos.slice(0, 3).map(function (c) {
          var r = c.registro;
          return (r.proposta && r.proposta !== 's/n')
            ? 'Proposta ' + r.proposta : F.resumirTexto(r.empreendimento, 60);
        })
      };
    }

    // Todas as propostas do empreendimento, para o valor total não ficar
    // partido quando ele tem mais de uma (ver "Empreendimento × proposta").
    var regs = achado.registros.slice().sort(function (a, b) { return a.id - b.id; });
    var r0 = regs[0];
    var doPainel = regs.filter(function (r) { return r.noEscopo && ETAPA_NO_UNIVERSO[r.etapa]; });
    var foraDoEscopo = regs.filter(function (r) { return !r.noEscopo; });
    var apoio = Util.soma(regs, function (r) { return r.apoio; });
    var contratado = Util.soma(regs, function (r) { return r.valorContratado; });
    var desembolsado = Util.soma(regs, function (r) { return r.valorLiberado || 0; });
    var comps = [];
    regs.forEach(function (r) { (r.componentes || []).forEach(function (k) { if (comps.indexOf(k) < 0) comps.push(k); }); });

    var html = '<p class="assistente__titulo-resp">' + escHtml(r0.empreendimento || '—') + '</p>';
    html += '<div class="assistente__recorte"><strong>Ficha da base</strong> — consulta direta à ' +
      'planilha, sem depender dos filtros da tela. Localizado por ' + escHtml(achado.via) + '.</div>';

    var ident = [
      ['Local', (r0.municipio || '—') + ' / ' + (r0.uf || '—') + ' · ' + (r0.regiao || '—')],
      ['Proponente', (r0.proponente || '—') + (r0.tipoProponente ? ' (' + r0.tipoProponente + ')' : '')],
      ['Tipologia', (r0.tipologia || '—') + (r0.situacaoClassificacao ? ' (' + r0.situacaoClassificacao + ')' : '')],
      ['Porte (apoio)', regs.length === 1 ? (r0.faixa || '—') : 'ver em cada proposta, abaixo'],
      ['Componentes citados', comps.length ? comps.map(rotuloComponente).join(', ') : 'Escopo não detalhado no nome'],
      ['Agente / fonte', (r0.agente || '—').trim() + ' · ' + (r0.fonte === 'OGU' ? 'OGU' : 'Financiamento (' + (r0.fonte || '—') + ')')],
      ['Ano da portaria', r0.rotuloAno || '—']
    ];
    html += lista(ident.map(function (p) {
      return '<strong>' + escHtml(p[0]) + ':</strong> ' + escHtml(p[1]);
    }));

    html += '<p><strong>' + (regs.length === 1 ? 'Proposta' : regs.length + ' propostas deste empreendimento') +
      '</strong> (valores da base):</p>';
    html += lista(regs.map(function (r) {
      var partes = [];
      partes.push('<strong>' + escHtml(identificacaoDe(r)) + '</strong>');
      partes.push(escHtml(r.situacao || '—'));
      if (r.execucao && r.execucao !== r.situacao) partes.push(escHtml(r.execucao));
      partes.push('apoio ' + F.moedaCurta(r.apoio));
      if (regs.length > 1 && r.faixa) partes.push('porte ' + escHtml(r.faixa));
      if (r.valorContratado) partes.push('contratado ' + F.moedaCurta(r.valorContratado));
      if (r.valorLiberado) partes.push('desembolsado ' + F.moedaCurta(r.valorLiberado));
      if (r.contrapartida) partes.push('contrapartida ' + F.moedaCurta(r.contrapartida));
      partes.push('<span class="assistente__suave">linha ' + r.id + ' da base</span>');
      return partes.join(' · ');
    }));

    if (regs.length > 1) {
      html += '<p>Somando as propostas: apoio <strong>' + F.moedaCurta(apoio) +
        '</strong> · contratado <strong>' + F.moedaCurta(contratado) + '</strong> · desembolsado <strong>' +
        F.moedaCurta(desembolsado) + '</strong>.</p>';
    }
    if (!doPainel.length) {
      html += '<p><strong>Não entra nos números do painel.</strong> ' +
        (foraDoEscopo.length === regs.length
          ? 'Este registro é de outro programa, fora do escopo deste painel.'
          : 'A situação é “' + escHtml(r0.situacao || '—') + '”: só propostas selecionadas e ' +
            'contratadas entram; habilitadas e desistências da habilitação ficam de fora.') + '</p>';
    } else if (doPainel.length < regs.length) {
      html += '<p class="assistente__suave">' + plural(doPainel.length, 'proposta entra', 'propostas entram') +
        ' nos números do painel; ' + F.inteiro(regs.length - doPainel.length) + ' fica de fora do escopo.</p>';
    }

    var alertas = {};
    regs.forEach(function (r) { (r.alertas || []).forEach(function (a) { alertas[a] = 1; }); });
    var dicAlertas = PG.Dados.meta.dicionarioAlertas || {};
    if (Object.keys(alertas).length) {
      html += '<p class="assistente__suave">Pontos de conferência: ' +
        Object.keys(alertas).map(function (a) { return escHtml(dicAlertas[a] || a); }).join(' · ') + '.</p>';
    }

    var esc = { f: Object.assign(filtrosDaTela(), {
      ano: 'todos', regiao: 'todas', uf: r0.uf, modo: 'todos',
      cenario: 'Consolidado'
    }), municipio: null, daTela: false };

    return {
      html: html,
      fatos: { tipo: 'ficha', via: achado.via, empreendimento: r0.empreendimento,
               uf: r0.uf, municipio: r0.municipio, tipologia: r0.tipologia, componentes: comps,
               propostas: regs.map(function (r) {
                 return { id: r.id, proposta: r.proposta, situacao: r.situacao, etapa: r.etapa, faixa: r.faixa,
                          apoio: r.apoio, valorContratado: r.valorContratado, noEscopo: r.noEscopo };
               }),
               apoio: apoio, contratado: contratado, desembolsado: desembolsado, noUniverso: doPainel.length },
      acoes: doPainel.length
        ? [{ rotulo: 'Ver no painel (UF ' + r0.uf + ')', tipo: 'propostas', esc: esc },
           { rotulo: 'Abrir o Radar de Propostas', tipo: 'link', href: 'propostas.html' }]
        : [{ rotulo: 'Abrir o Radar de Propostas', tipo: 'link', href: 'propostas.html' }],
      sugestoes: ['Qual a proposta de maior investimento?', 'Como conferir um número?']
    };
  }

  /** Mesma identificação usada no resto do painel (ver ident), com inicial
   *  maiúscula para servir de rótulo da linha na ficha. */
  function identificacaoDe(r) {
    var t = ident(r);
    return t.charAt(0).toUpperCase() + t.slice(1);
  }


  /* ======================================================================
     8. DECISÃO: qual resposta dar
     ====================================================================== */

  var contexto = { ultima: null };

  function melhorConceito(n) {
    var melhor = null, melhorPeso = 0;
    BASE_CONCEITOS.forEach(function (t) {
      var peso = 0;
      t.chaves.forEach(function (ch) {
        if (tem(n, ch)) peso += ch.split(' ').length * 2 + 1;
      });
      if (peso > melhorPeso) { melhor = t; melhorPeso = peso; }
    });
    return melhor ? { topico: melhor, peso: melhorPeso } : null;
  }

  var AJUDA_EXEMPLOS = [
    'Resumo do que estou vendo',
    'Qual a proposta de maior investimento?',
    'Quanto foi selecionado e contratado em SP?',
    'Quantas propostas citam drenagem?',
    'Liste os municípios com propostas contratadas',
    'Quais os maiores proponentes?',
    'Qual UF tem mais propostas?',
    'Qual a conversão em contratação?',
    'Quanto já foi desembolsado?',
    'Como conferir um número?'
  ];

  function respostaAjuda(prefixo) {
    return {
      html: (prefixo ? '<p>' + prefixo + '</p>' : '') +
        '<p>Posso ajudar de três formas:</p>' + lista([
          '<strong>Números</strong> — valores, propostas, componentes do escopo (pavimentação, ' +
            'drenagem, calçadas...), conversão e desembolso, para o recorte que você citar: UF, ' +
            'região, ano, tipologia, porte, município, “contratado” ou “selecionado”.',
          '<strong>Listas</strong> — maiores e menores propostas, empreendimentos, proponentes, ' +
            'municípios, UFs, regiões, anos, tipologias, portes, situações e agentes, por valor ' +
            'ou por número de propostas.',
          '<strong>Ficha de um empreendimento</strong> — digite o número da proposta, do contrato ' +
            'ou o nome e eu mostro tudo o que a base tem sobre ele, inclusive se ele entra ou ' +
            'não nos números do painel.',
          '<strong>Conceitos</strong> — selecionado × contratado, tipologia, componentes, porte, ' +
            'desembolso, escopo, funil, fonte de recursos.',
          '<strong>Rastreio</strong> — de onde vem cada número, com a lista de empreendimentos ' +
            'e botões que levam até o dado na tela.'
        ]),
      fatos: { tipo: 'ajuda' }, acoes: [], sugestoes: AJUDA_EXEMPLOS.slice(0, 6)
    };
  }

  function responder(texto) {
    var original = String(texto || '').trim();
    if (!original) return respostaAjuda('');
    if (!PG.Dados || !PG.Dados.registros || !PG.Dados.registros.length) {
      return { html: '<p>A base ainda está carregando. Tente de novo em instantes.</p>',
               fatos: { tipo: 'carregando' }, acoes: [], sugestoes: [] };
    }
    var n = norm(original);
    ultimosFatos = null;

    if (/^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa)( .*)?$/.test(n) && n.split(' ').length <= 4) {
      return respostaAjuda('Olá! Sou o assistente do painel.');
    }
    if (/^(obrigad[oa]|valeu|show|perfeito|otimo|ok)\b/.test(n) && n.split(' ').length <= 4) {
      return { html: '<p>Por nada! Se surgir outra dúvida sobre os números, é só perguntar.</p>',
               fatos: { tipo: 'agradecimento' }, acoes: [], sugestoes: [] };
    }
    if (/\b(ajuda|help|o que (voce )?(pode|sabe|consegue)|o que posso perguntar|exemplos)\b/.test(n)) {
      return respostaAjuda('');
    }

    // Um número de proposta ou de contrato identifica um
    // registro sem ambiguidade — vem antes de qualquer outra leitura.
    var achadoNumero = acharRegistro(original, n, { somenteNumero: true });
    if (achadoNumero) { contexto.ultima = null; return respostaFicha(achadoNumero); }

    var ents = extrairEntidades(original);
    var entr = detectarEntregas(ents.restanteEntregas);

    // "Me fale sobre…", "o que entrega…", "detalhes de…": o usuário quer a
    // ficha de um empreendimento, e aí basta um nome aproximado.
    if (temAlgum(n, MARCADORES_FICHA)) {
      var achadoNome = acharRegistro(original, n, { minimo: 1 });
      if (achadoNome) { contexto.ultima = null; return respostaFicha(achadoNome); }
      // "Me fale sobre Uberlândia": município citado, sem empreendimento → resumo do município.
      var entsMun = extrairEntidades(original);
      if (entsMun.municipio) { contexto.ultima = { tipo: 'resumo' }; return respostaResumo(entsMun); }
    }
    var ehConceito = !!temAlgum(n, MARCADORES_CONCEITO) || /^como\b/.test(n);
    var conceito = melhorConceito(n);

    var pedeValor = /\b(quanto|quantos reais|valor|valores|investimento|investimentos|investido|recurso|recursos|montante|gasto|gastos|custa|custou|r)\b/.test(n);
    var pedeQuantidade = /\b(quantos|quantas|quantidade|total de|numero de)\b/.test(n);
    var pedeRanking = /\b(maior|maiores|menor|menores|top|ranking|principais|lidera|mais|menos|ultimo|ultimos)\b/.test(n);
    var pedeFunil = /\b(funil|conversao|converte|converteu|a contratar|em execucao|falta contratar|faltam contratar|desistencia|desistencias)\b/.test(n);
    var pedeResumo = /\b(resumo|resuma|resumir|panorama|visao geral|situacao atual|numeros principais|principais numeros|o que estou vendo|o que to vendo|explique a tela|explicar a tela)\b/.test(n);
    // Contagem de ...: "município"/"estado" só contam como objeto da contagem
    // quando não são o recorte citado ("abrigos no município de Campinas").
    var objetosDeContagem = ['proposta', 'propostas', 'empreendimento', 'empreendimentos',
      'contratos', 'obras'];
    if (!ents.municipio) objetosDeContagem.push('municipio', 'municipios', 'cidade', 'cidades');
    if (!ents.ufs.length) objetosDeContagem.push('ufs', 'estados');
    var pedeContagem = pedeQuantidade && !!temAlgum(n, objetosDeContagem);
    var pedeEntrega = entr.chaves.length > 0 && !pedeFunil;
    // Componentes são medidos em R$ e em nº de propostas: "quanto foi para
    // drenagem?" e "quantas propostas citam drenagem?" têm a mesma resposta.
    // "Quantas propostas de BRT?" conta propostas; BRT é recorte, não item.
    if (pedeEntrega && pedeContagem && entr.chaves.every(function (k) {
      return ENTREGA_SOBREPOSTA.indexOf(k) >= 0; })) pedeEntrega = false;
    // Palavras que poderiam ser item ou recorte: sem pergunta de entrega, são recorte.
    if (!pedeEntrega && ents.tipologiasAmbiguas.length) {
      ents.tipologiasAmbiguas.forEach(function (t) {
        if (ents.tipologias.indexOf(t) < 0) ents.tipologias.push(t);
      });
    }
    // A métrica sai do texto antes da dimensão: em "qual UF tem mais propostas",
    // "propostas" é o que se conta, e a dimensão é a UF.
    var dimRanking = dimensaoDoRanking(metricaDoRanking(ents.restante).texto, ents);
    // Listagem: "liste/apresente/quais + <dimensão>" sem pedir maior/menor nem contar.
    var dimLista = dimensaoDaLista(ents.restante, ents);
    var pedeLista = !!dimLista && !pedeRanking && !pedeQuantidade && !pedeFunil && !ehConceito &&
      (VERBOS_DE_LISTA.test(n) || new RegExp('^(os |as |em que |que )?(' +
        DIMENSOES.map(function (d) { return d[1].join('|'); }).join('|') + ')\\b').test(n));
    var rankingDeEntrega = pedeEntrega && pedeRanking && dimRanking && !/\b(quantos|quantas)\b/.test(n);
    var pedeDesembolso = !ehConceito && !pedeEntrega && !pedeLista &&
      /\b(desembolso|desembolsos|desembolsado|desembolsada|desembolsar|liberado|liberados|execucao financeira)\b/.test(n) &&
      !(pedeRanking && dimRanking);
    var temEntidade = ents.ufs.length || ents.regiao || ents.ano || ents.tipologias.length ||
      ents.municipio || ents.cenario || ents.visao;

    var resp = null, ctx = null;

    // 1. Conceito explícito ("o que é", "diferença entre"...) vence, se houver tema.
    if (ehConceito && conceito && !(pedeEntrega && /porque|por que/.test(n))) {
      resp = montarConceito(conceito.topico);
    }
    // 1b. Desembolso / execução financeira
    else if (pedeDesembolso) { resp = respostaDesembolso(ents); ctx = { tipo: 'desembolso' }; }
    // 2. Resumo da tela
    else if (pedeResumo) { resp = respostaResumo(ents); ctx = { tipo: 'resumo' }; }
    // 3. Funil / conversão
    else if (pedeFunil && !pedeRanking) { resp = respostaFunil(ents); ctx = { tipo: 'funil' }; }
    // 3b. Listagem completa ("liste os municípios com propostas contratadas")
    else if (pedeLista) {
      resp = respostaListagem(ents, n, pedeEntrega ? entr.chaves[0] : null, dimLista);
      ctx = { tipo: 'lista', dim: dimLista, chave: pedeEntrega ? entr.chaves[0] : null };
    }
    // 4. Ranking de uma entrega ("qual UF tem mais estações?")
    else if (rankingDeEntrega) {
      resp = respostaRanking(ents, n, entr.chaves[0]); ctx = { tipo: 'ranking' };
    }
    // 5. Entregas (km, estações, veículos...), inclusive "por que há N veículos?"
    else if (pedeEntrega) {
      resp = respostaEntrega(ents, entr.chaves);
      ctx = { tipo: 'entrega', chaves: entr.chaves };
    }
    // 5b. Ranking de valor
    else if (pedeRanking && (dimRanking || /\b(qual|quais|quem)\b/.test(n))) {
      resp = respostaRanking(ents, n, null); ctx = { tipo: 'ranking' };
    }
    // 7. Contagem de propostas / municípios
    else if (pedeContagem) { resp = respostaContagem(ents, n); ctx = { tipo: 'contagem' }; }
    // 8. Valor
    else if (pedeValor && (temEntidade || !conceito)) { resp = respostaValor(ents); ctx = { tipo: 'valor' }; }
    // 9. Conceito sem marcador ("tipologia", "radar", "exportar"...)
    else if (conceito) { resp = montarConceito(conceito.topico); }
    // 10. Pergunta de seguimento ("e na Bahia?")
    else if (temEntidade && contexto.ultima && n.split(' ').length <= 8) {
      var u = contexto.ultima;
      var chamar = {
        resumo: function () { return respostaResumo(ents); },
        funil: function () { return respostaFunil(ents); },
        entrega: function () { return respostaEntrega(ents, u.chaves); },
        desembolso: function () { return respostaDesembolso(ents); },
        ranking: function () { return respostaRanking(ents, n, null); },
        lista: function () { return respostaListagem(ents, n, u.chave, u.dim); },
        contagem: function () { return respostaContagem(ents, n); },
        valor: function () { return respostaValor(ents); }
      }[u.tipo];
      if (chamar) { resp = chamar(); ctx = u; }
    }
    // 11. Só entidade sem contexto: assume valor
    if (!resp && temEntidade) { resp = respostaValor(ents); ctx = { tipo: 'valor' }; }

    // Último recurso antes de desistir: a pergunta pode citar o nome de um
    // empreendimento sem nenhuma palavra que eu reconheça.
    if (!resp) {
      var porNome = acharRegistro(original, n, { minimo: 2.4 });
      if (porNome) { contexto.ultima = null; return respostaFicha(porNome); }
    }
    if (!resp) {
      resp = respostaAjuda('Não consegui entender essa pergunta. Para não chutar uma resposta, ' +
        'veja o que sei responder:');
    }
    if (ctx) contexto.ultima = ctx;
    if (ultimosFatos && !resp.fatos) resp.fatos = ultimosFatos;
    return resp;
  }

  function montarConceito(t) {
    var html = '<p class="assistente__titulo-resp">' + escHtml(t.titulo) + '</p>' + t.html();
    var acoes = (t.acoes || []).map(function (a) {
      return a.tipo === 'aplicar'
        ? { rotulo: a.rotulo, tipo: 'aplicar',
            esc: { f: Object.assign(filtrosDaTela(), { cenario: a.cenario || 'Consolidado', ano: 'todos',
              regiao: 'todas', uf: 'todas', modo: 'todos' }), municipio: null, daTela: false } }
        : a;
    });
    return { html: html, fatos: ultimosFatos || { tipo: 'conceito', id: t.id },
             acoes: acoes, sugestoes: t.sugestoes || [] };
  }

  /* ======================================================================
     9. INTERFACE
     ====================================================================== */

  var ui = {};

  function criarBotaoAcao(a) {
    if (a.tipo === 'link') {
      return Util.el('a', { 'class': 'assistente__acao', href: a.href, texto: a.rotulo });
    }
    var b = Util.el('button', { type: 'button', 'class': 'assistente__acao', texto: a.rotulo });
    if (a.dica) b.title = a.dica;
    b.addEventListener('click', function () {
      var tipo = a.tipo === 'propostasTela' ? 'propostas' : a.tipo;
      var param = a;
      if (a.tipo === 'propostasTela') {
        param = { esc: { f: filtrosDaTela(), municipio: null, daTela: true } };
      }
      if (EXECUTAR[tipo]) EXECUTAR[tipo](param);
      if (window.matchMedia && window.matchMedia('(max-width: 780px)').matches) fechar();
    });
    return b;
  }

  function adicionar(classe, conteudo) {
    var m = Util.el('div', { 'class': 'assistente__msg assistente__msg--' + classe });
    if (typeof conteudo === 'string' && classe === 'usuario') m.textContent = conteudo;
    else m.innerHTML = conteudo;
    ui.log.appendChild(m);
    return m;
  }

  function limparSugestoes() {
    Array.prototype.forEach.call(ui.log.querySelectorAll('.assistente__sugestoes'), function (el) {
      el.parentNode.removeChild(el);
    });
  }

  function mostrarSugestoes(lista) {
    limparSugestoes();
    if (!lista || !lista.length) return;
    var box = Util.el('div', { 'class': 'assistente__sugestoes' });
    lista.forEach(function (s) {
      var b = Util.el('button', { type: 'button', 'class': 'assistente__chip', texto: s });
      b.addEventListener('click', function () { perguntar(s); });
      box.appendChild(b);
    });
    ui.log.appendChild(box);
  }

  function rolar() { ui.log.scrollTop = ui.log.scrollHeight; }

  function perguntar(texto) {
    var t = String(texto || '').trim();
    if (!t) return;
    limparSugestoes();
    adicionar('usuario', t);
    var resp;
    try { resp = responder(t); }
    catch (erro) {
      console.error(erro);
      resp = { html: '<p>Não consegui montar essa resposta. Tente reformular a pergunta.</p>',
               acoes: [], sugestoes: AJUDA_EXEMPLOS.slice(0, 4) };
    }
    var msg = adicionar('assistente', resp.html);
    if (resp.acoes && resp.acoes.length) {
      var box = Util.el('div', { 'class': 'assistente__acoes' });
      resp.acoes.forEach(function (a) { box.appendChild(criarBotaoAcao(a)); });
      msg.appendChild(box);
    }
    mostrarSugestoes(resp.sugestoes);
    rolar();
  }

  function abrir() {
    ui.painel.classList.remove('oculto');
    ui.fab.setAttribute('aria-expanded', 'true');
    ui.fab.classList.add('oculto');
    if (!ui.log.children.length) boasVindas();
    setTimeout(function () { ui.campo.focus(); }, 30);
  }

  function fechar() {
    ui.painel.classList.add('oculto');
    ui.fab.classList.remove('oculto');
    ui.fab.setAttribute('aria-expanded', 'false');
    ui.fab.focus();
  }

  function boasVindas() {
    adicionar('assistente',
      '<p><strong>Olá! Sou o assistente do painel.</strong> Respondo com os números desta tela ' +
      'e explico as regras de cada indicador. Tudo é calculado no seu navegador: nenhuma pergunta ' +
      'sai daqui.</p><p>Experimente:</p>');
    mostrarSugestoes(['Resumo do que estou vendo', 'Qual a proposta de maior investimento?',
      'Quanto já foi desembolsado?', 'Qual a diferença entre selecionado e contratado?',
      'Quantas propostas citam drenagem?', 'Como conferir um número?']);
  }

  var ICONE_CHAT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>' +
    '<path d="M9 11h6M9 14h4"/></svg>';

  function montarUI() {
    if (document.getElementById('assistenteFab')) return;
    ui.fab = Util.el('button', {
      type: 'button', id: 'assistenteFab', 'class': 'assistente__fab',
      'aria-label': 'Abrir o assistente do painel', 'aria-expanded': 'false',
      'aria-controls': 'assistentePainel',
      html: ICONE_CHAT + '<span class="assistente__fab-texto">Dúvidas?</span>'
    });
    ui.campo = Util.el('input', {
      type: 'text', id: 'assistenteCampo', autocomplete: 'off',
      placeholder: 'Pergunte sobre os números ou as regras…',
      'aria-label': 'Digite sua pergunta', maxlength: '240'
    });
    ui.log = Util.el('div', { 'class': 'assistente__log', role: 'log', 'aria-live': 'polite' });
    var btnFechar = Util.el('button', { type: 'button', 'class': 'assistente__icone',
      'aria-label': 'Fechar o assistente', texto: '×' });
    var btnLimpar = Util.el('button', { type: 'button', 'class': 'assistente__icone',
      'aria-label': 'Limpar a conversa', title: 'Limpar a conversa', texto: '↺' });
    var form = Util.el('form', { 'class': 'assistente__form', autocomplete: 'off' }, [
      ui.campo,
      Util.el('button', { type: 'submit', 'class': 'assistente__enviar', texto: 'Enviar' })
    ]);
    ui.painel = Util.el('section', {
      id: 'assistentePainel', 'class': 'assistente oculto', role: 'dialog',
      'aria-label': 'Assistente do painel'
    }, [
      Util.el('header', { 'class': 'assistente__cabecalho' }, [
        Util.el('div', {}, [
          Util.el('div', { 'class': 'assistente__nome', texto: 'Assistente do painel' }),
          Util.el('div', { 'class': 'assistente__sub',
            texto: 'Responde com os números desta tela · roda no seu navegador, sem IA externa' })
        ]),
        Util.el('div', { 'class': 'assistente__botoes' }, [btnLimpar, btnFechar])
      ]),
      ui.log, form
    ]);

    document.body.appendChild(ui.fab);
    document.body.appendChild(ui.painel);

    ui.fab.addEventListener('click', abrir);
    btnFechar.addEventListener('click', fechar);
    btnLimpar.addEventListener('click', function () {
      ui.log.innerHTML = ''; contexto.ultima = null; boasVindas(); ui.campo.focus();
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var t = ui.campo.value; ui.campo.value = '';
      perguntar(t);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && !ui.painel.classList.contains('oculto')) fechar();
    });
  }

  document.addEventListener('DOMContentLoaded', montarUI);

  PG.Assistente = {
    responder: responder,
    perguntar: perguntar,
    abrir: function () { montarUI(); abrir(); },
    // Expostos para auditoria (auditoria/f_assistente.js)
    _reset: function () { contexto.ultima = null; },
    _extrairEntidades: extrairEntidades,
    _norm: norm
  };

})(window.PG);
