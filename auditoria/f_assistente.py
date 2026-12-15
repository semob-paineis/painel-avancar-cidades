#!/usr/bin/env python3
"""Auditoria do assistente: gera perguntas com recorte conhecido, roda o assistente no
navegador e confere cada número citado contra um cálculo independente feito em Python
direto sobre dados.json (sem reutilizar nenhuma função do painel).

Avançar Cidades: recortes por porte (faixa de apoio), UF, região, ano, tipologia e
município; componentes do escopo medidos em R$ e nº de propostas; execução financeira."""
import json, subprocess, sys, itertools, re, os, collections, tempfile
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = sys.argv[1] if len(sys.argv) > 1 else os.path.join(AQUI, '..')
D = json.load(open(f'{RAIZ}/dados.json'))
REG = [r for r in D['registros'] if r['noEscopo']]
COMP = {c['chave']: c for c in D['meta']['componentes']}
FAIXAS = D['meta']['opcoes']['faixas']
UFS = D['meta']['opcoes']['ufs']; REGIOES = D['meta']['opcoes']['regioes']
ANOS = D['meta']['opcoes']['anos']; TIPS = D['meta']['opcoes']['tipologias']
NOME_UF = {'AC':'Acre','AL':'Alagoas','AM':'Amazonas','BA':'Bahia','CE':'Ceará','DF':'Distrito Federal','ES':'Espírito Santo','GO':'Goiás','MA':'Maranhão','MG':'Minas Gerais','MS':'Mato Grosso do Sul','MT':'Mato Grosso','PB':'Paraíba','PE':'Pernambuco','PI':'Piauí','PR':'Paraná','RJ':'Rio de Janeiro','RN':'Rio Grande do Norte','RO':'Rondônia','RR':'Roraima','RS':'Rio Grande do Sul','SC':'Santa Catarina','SE':'Sergipe','SP':'São Paulo','TO':'Tocantins','PA':'Pará','AP':'Amapá'}
FRASE_TIP = {'Qualificação viária':'qualificação viária','Sistema viário estrutural':'sistema viário estrutural',
             'Qualificação viária e mobilidade ativa':'mobilidade ativa',
             'Qualificação viária com estudos e planos':'estudos e planos',
             'Transporte público coletivo':'transporte coletivo','Estudos, projetos e planos':'apenas estudos'}
FRASE_PORTE = {'Até R$ 10 mi':'de até R$ 10 milhões','R$ 10 a 30 mi':'de R$ 10 a 30 milhões',
               'R$ 30 a 100 mi':'de R$ 30 a 100 milhões','Acima de R$ 100 mi':'acima de R$ 100 milhões'}
# Palavra usada na pergunta para cada componente
PAL_COMP = {'pavimentacao':'pavimentação','drenagem':'drenagem','sinalizacao':'sinalização',
            'iluminacao':'iluminação','estruturais':'duplicação','calcadas':'calçadas',
            'ativa':'ciclovia','coletivo':'transporte público','estudos':'estudos'}
TELA = dict(cenario='Consolidado', visao='selecionado')

import unicodedata
def norm(t):
    t = unicodedata.normalize('NFD', str(t or '').lower())
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    t = re.sub(r'[^a-z0-9\s]', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()

def chave_proposta(r):
    """Mesma chave de agregarPropostasSelecao (painel.js)."""
    p = r.get('proposta')
    return p if (p and p != 's/n') else '|'.join([r['uf'], r['municipio'], r['empreendimento']])

def agente_de(r):
    a = (r.get('agente') or 'Não informado').upper()
    if 'CAIXA' in a: return 'CAIXA'
    if 'BRDE' in a or 'BDRE' in a: return 'BRDE'
    if 'FOMENTO' in a: return 'Fomento Paraná'
    return 'Outros'

CHAVE_DIM = {
    'uf': lambda r: r['uf'],
    'regiao': lambda r: r['regiao'],
    'ano': lambda r: r['rotuloAno'],
    'tipologia': lambda r: tip(r),
    'municipio': lambda r: f"{r['municipio']} ({r['uf']})",
    'proposta': chave_proposta,
    'empreendimento': lambda r: r.get('empreendimento') or '—',
    'proponente': lambda r: (r.get('proponente') or 'Não informado') + ' (' + r['uf'] + ')',
    'situacao': lambda r: r.get('situacao') or 'Não informada',
    'execucao': lambda r: r.get('execucao') or 'Não informado',
    'porte': lambda r: r.get('faixa') or 'Não informado',
    'fonte': lambda r: 'OGU' if r['fonte'] == 'OGU' else 'Financiamento (FGTS)',
    'agente': agente_de,
}

def tip(r):
    return r.get('tipologia') or 'Não classificado'

def recorte(s):
    out = []
    for r in REG:
        if s['cenario'] != 'Consolidado' and r['faixa'] != s['cenario']: continue
        if s.get('ano') and r['rotuloAno'] != s['ano']: continue
        if s.get('regiao') and r['regiao'] != s['regiao']: continue
        if s.get('uf') and r['uf'] != s['uf']: continue
        if s.get('modo') and tip(r) != s['modo']: continue
        if s.get('municipio') and r['municipio'] != s['municipio']: continue
        out.append(r)
    return out

def val(r, vis):
    return r['apoio'] if vis == 'selecionado' else r['valorContratado']
def selec(l): return [r for r in l if r['etapa'] in ('contratado','aContratar','desistencia')]
def contr(l): return [r for r in l if r['etapa']=='contratado']
def soma(l, f): return sum((f(r) or 0) for r in l)
def com_comp(l, k): return [r for r in l if k in (r.get('componentes') or [])]

def fmt_scope(s):
    p = []
    if s.get('uf'): p.append('em ' + (NOME_UF[s['uf']] if s.get('_nome') else s['uf']))
    elif s.get('regiao'): p.append('na região ' + s['regiao'])
    if s.get('ano'): p.append('em ' + s['ano'])
    if s.get('modo'): p.append('em ' + FRASE_TIP[s['modo']])
    if s.get('municipio'): p.append('no município de ' + s['municipio'])
    if s['cenario'] != 'Consolidado': p.append('nas propostas ' + FRASE_PORTE[s['cenario']])
    return ' '.join(p)

def escopos():
    L = []
    base = dict(cenario='Consolidado')
    for c in ['Consolidado'] + FAIXAS: L.append(dict(base, cenario=c))
    for u in UFS: L.append(dict(base, uf=u)); L.append(dict(base, uf=u, _nome=True)) if u not in ('PA','AP') else None
    for g in REGIOES: L.append(dict(base, regiao=g))
    for a in ANOS: L.append(dict(base, ano=a))
    for t in TIPS: L.append(dict(base, modo=t))
    ms = sorted({r['municipio'] for r in REG if r['municipio'] and len(r['municipio'])>=4 and r['municipio'] not in NOME_UF.values() and ',' not in r['municipio']})
    for m in ms: L.append(dict(base, municipio=m))
    # combinações
    for u, t in itertools.product(['SP','MS','SC','MG','PR','RS'], TIPS): L.append(dict(base, uf=u, modo=t))
    for a, t in itertools.product(ANOS, TIPS[:2]): L.append(dict(base, ano=a, modo=t))
    for g, a in itertools.product(REGIOES, ANOS): L.append(dict(base, regiao=g, ano=a))
    for c, u in itertools.product(FAIXAS, ['SP','MS','SC','MG','PR']): L.append(dict(base, cenario=c, uf=u))
    for c, t in itertools.product(FAIXAS, TIPS): L.append(dict(base, cenario=c, modo=t))
    return L

def com_visao(s, v):
    d = dict(s); d['_visao'] = v; return d

def monta():
    Q = []  # (pergunta, tipo, escopo_esperado, extra)
    for s in escopos():
        for v in (None, 'selecionado', 'contratado'):
            vis = {None:'', 'selecionado':'selecionado ', 'contratado':'contratado '}[v]
            sv = dict(s, visao=(v or 'selecionado'))
            Q.append((f"Quanto de investimento {vis}{fmt_scope(s)}?", 'valor', sv, {'mencionou': v}))
        sv = dict(s, visao='selecionado')
        Q.append((f"Resumo {fmt_scope(s)}", 'resumo', sv, {}))
        Q.append((f"Quantas propostas {fmt_scope(s)}?", 'contagem', sv, {}))
        Q.append((f"Qual a conversão do funil {fmt_scope(s)}?", 'funil', sv, {}))
        Q.append((f"Quanto já foi desembolsado {fmt_scope(s)}?", 'desembolso', sv, {}))
    for s in escopos():
        for k in COMP:
            if (s.get('modo') or s.get('municipio') or s.get('ano')) and k not in ('pavimentacao', 'drenagem', 'ativa'):
                continue
            Q.append((f"Quantas propostas citam {PAL_COMP[k]} {fmt_scope(s)}?", 'componente',
                      dict(s, visao='selecionado'), {'chave': k}))
    PL = {'uf':'UFs','regiao':'regiões','ano':'anos','tipologia':'tipologias','municipio':'municípios',
          'fonte':'fontes','agente':'agentes','proposta':'propostas','empreendimento':'empreendimentos',
          'proponente':'proponentes','situacao':'situações','execucao':'estágios de execução',
          'porte':'portes'}
    SG = {'uf':'UF','regiao':'região','ano':'ano','tipologia':'tipologia','municipio':'município',
          'fonte':'fonte','agente':'agente','empreendimento':'empreendimento','proponente':'proponente',
          'situacao':'situação','porte':'porte'}
    for dim in PL:
        for s in escopos():
            if dim == 'uf' and (s.get('uf') or s.get('municipio') or s.get('regiao')): continue
            if dim == 'regiao' and (s.get('uf') or s.get('municipio') or s.get('regiao')): continue
            if dim == 'ano' and s.get('ano'): continue
            if dim == 'tipologia' and s.get('modo'): continue
            if dim == 'porte' and s['cenario'] != 'Consolidado': continue
            if s.get('municipio'): continue
            for v in ('selecionado','contratado'):
                Q.append((f"Quais as maiores {PL[dim]} em investimento {v} {fmt_scope(s)}?",
                          'ranking', dict(s, visao=v), {'dim': dim, 'metrica': 'valor'}))
            if dim in SG:
                Q.append((f"Qual {SG[dim]} tem mais propostas {fmt_scope(s)}?",
                          'ranking', dict(s, visao='selecionado'), {'dim': dim, 'metrica': 'propostas'}))
    # Listagens completas ("me apresente a lista dos municípios com propostas contratadas")
    FRASES_LISTA = [
        ("Me apresente a lista dos {pl} com propostas contratadas {sc}", 'contratado'),
        ("Liste os {pl} com propostas selecionadas {sc}", 'selecionado'),
        ("Quais {pl} têm propostas contratadas {sc}?", 'contratado'),
        ("Relação dos {pl} com propostas selecionadas {sc}", 'selecionado'),
    ]
    for dim in ('municipio', 'proponente', 'uf', 'regiao', 'tipologia'):
        for s in escopos():
            if dim in ('uf', 'regiao') and (s.get('uf') or s.get('municipio') or s.get('regiao')): continue
            if dim == 'tipologia' and s.get('modo'): continue
            if s.get('municipio'): continue
            for modelo, v in FRASES_LISTA:
                Q.append((modelo.format(pl=PL[dim], sc=fmt_scope(s)).replace('  ', ' ').strip(),
                          'listagem', dict(s, visao=v), {'dim': dim, 'metrica': 'valor'}))
    # Rankings de um componente por dimensão ("qual UF tem mais investimento com drenagem")
    for dim in ('uf','regiao','tipologia','proposta','municipio'):
        for k in ('pavimentacao','drenagem','calcadas','ativa','estudos'):
            for s in escopos()[:6]:
                if dim in ('uf','regiao') and (s.get('uf') or s.get('regiao')): continue
                art = {'uf':'UF','regiao':'região','tipologia':'tipologia',
                       'proposta':'proposta','municipio':'município'}[dim]
                Q.append((f"Qual {art} tem maior investimento em {PAL_COMP[k]} {fmt_scope(s)}?",
                          'ranking', dict(s, visao='selecionado'),
                          {'dim': dim, 'metrica': 'entrega', 'chave': k}))
    # Ficha: toda proposta da base, pelo número e, se houver, pelo contrato
    for r in D['registros']:
        pr = str(r.get('proposta') or '').strip()
        if pr and pr != 's/n':
            Q.append((f"Me fale sobre a proposta {pr}", 'ficha', None, {'token': pr}))
        ct = str(r.get('contrato') or '').strip()
        if len(ct) >= 6 and not re.match(r'^(19|20)\d{2}$', ct):
            Q.append((f"Detalhes do contrato {ct}", 'ficha', None, {'token': ct}))
    for r in REG[:25]:
        Q.append((f"linha {r['id']} da base", 'ficha', None, {'linha': r['id']}))
    return Q

def igual(a, b, tol=1e-6):
    return abs((a or 0) - (b or 0)) <= tol * max(1, abs(b or 0))

def verificar(q, tipo, s, extra, resp, falhas):
    f = resp.get('fatos') or {}
    if 'erro' in resp: falhas.append((q, 'EXCEÇÃO ' + resp['erro'][:200])); return
    def falha(m): falhas.append((q, m))
    if f.get('tipo') != tipo:
        falha(f"intenção errada: esperado {tipo}, veio {f.get('tipo')}"); return
    # recorte conferido: filtros devolvidos == recorte pedido
    def conf_filtros(F, municipio):
        ok = (F['cenario']==s['cenario'] and (F['ano']==(s.get('ano') or 'todos')) and
              (F['regiao']==(s.get('regiao') or 'todas')) and (F['uf']==(s.get('uf') or 'todas')) and
              (F['modo']==(s.get('modo') or 'todos')) and (municipio==s.get('municipio')))
        if not ok: falha(f"recorte interpretado errado: pedido {({k:v for k,v in s.items() if not k.startswith('_')})}, veio {F} mun={municipio}")
        return ok
    if tipo == 'ficha':
        token, linha = extra.get('token'), extra.get('linha')
        alvo = None
        for r in D['registros']:
            ids = []
            pr = str(r.get('proposta') or '').strip()
            if pr and pr != 's/n': ids.append(pr)
            if r.get('contrato'): ids.append(str(r['contrato']).strip())
            if (token and token in ids) or (linha is not None and r['id'] == linha):
                alvo = r; break
        if alvo is None:
            falha('pergunta de ficha sem registro correspondente na base'); return
        esperados = [r for r in D['registros']
                     if norm(r.get('empreendimento')) == norm(alvo.get('empreendimento'))
                     and r['uf'] == alvo['uf']]
        if f.get('ambiguo'): falha('ficha devolveu lista de candidatos'); return
        ids_resp = sorted(p['id'] for p in f.get('propostas', []))
        if ids_resp != sorted(r['id'] for r in esperados):
            falha(f"ficha: linhas {ids_resp} x esperado {sorted(r['id'] for r in esperados)}"); return
        if f.get('empreendimento') != alvo.get('empreendimento'): falha('ficha: empreendimento diferente')
        if f.get('uf') != alvo['uf']: falha('ficha: UF diferente')
        if not igual(f.get('apoio'), sum(r['apoio'] or 0 for r in esperados)): falha('ficha: soma do apoio')
        if not igual(f.get('contratado'), sum(r['valorContratado'] or 0 for r in esperados)):
            falha('ficha: soma do contratado')
        if not igual(f.get('desembolsado'), sum(r.get('valorLiberado') or 0 for r in esperados)):
            falha('ficha: soma do desembolsado')
        if f.get('tipologia') != alvo.get('tipologia'): falha('ficha: tipologia diferente')
        porte = {p['id']: p.get('faixa') for p in f.get('propostas', [])}
        if any(porte.get(r['id']) != r.get('faixa') for r in esperados): falha('ficha: porte diferente')
        no_universo = len([r for r in esperados if r['noEscopo'] and r['etapa'] in ('contratado','aContratar','desistencia')])
        if f.get('noUniverso') != no_universo: falha(f"ficha: propostas no painel {f.get('noUniverso')} x {no_universo}")
        return

    rec = recorte(s); sel = selec(rec); con = contr(rec)
    vis = s['visao']; uni = sel if vis=='selecionado' else con
    if tipo == 'valor':
        it = f['itens'][0]
        if not conf_filtros(it['filtros'], it['municipio']): return
        if extra['mencionou'] and it['filtros']['visao'] != extra['mencionou']: falha('visão mencionada ignorada')
        for nome, v in (('selecionado', soma(sel, lambda r: val(r,'selecionado'))), ('contratado', soma(con, lambda r: val(r,'contratado')))):
            if not igual(it[nome], v): falha(f"valor {nome}: assistente {it[nome]} x independente {v}")
        if it['propostasSel'] != len(sel) or it['propostasCon'] != len(con): falha('contagem de propostas')
        if not igual(it['valor'], soma(uni, lambda r: val(r, vis))): falha('valor da visão')
    elif tipo == 'resumo':
        if not conf_filtros(f['filtros'], f['municipio']): return
        v = soma(uni, lambda r: val(r, vis))
        chk = [('valor', v), ('propostas', len(uni)), ('selecionado', soma(sel, lambda r: val(r,'selecionado'))),
               ('contratado', soma(con, lambda r: val(r,'contratado'))), ('propostasSel', len(sel)), ('propostasCon', len(con)),
               ('municipios', len({(r['uf'],r['municipio']) for r in uni})), ('ufs', len({r['uf'] for r in uni})),
               ('desembolsado', soma(con, lambda r: r.get('valorLiberado'))),
               ('contrapartida', soma(uni, lambda r: r.get('contrapartida')))]
        for k, e in chk:
            if not igual(f[k], e): falha(f"resumo.{k}: {f[k]} x {e}")
    elif tipo == 'contagem':
        it = f['itens'][0]
        if not conf_filtros(it['filtros'], it['municipio']): return
        if it['propostas'] != len(uni): falha(f"propostas {it['propostas']} x {len(uni)}")
        if it['municipios'] != len({(r['uf'],r['municipio']) for r in uni}): falha('municípios')
        if it['ufs'] != len({r['uf'] for r in uni}): falha('ufs')
    elif tipo == 'funil':
        if not conf_filtros(f['filtros'], f['municipio']): return
        ds = [r for r in con if (r.get('valorLiberado') or 0) > 0]
        exp = [(len(sel), soma(sel, lambda r: val(r,'selecionado'))), (len(con), soma(con, lambda r: r['valorContratado'])), (len(ds), soma(con, lambda r: r.get('valorLiberado')))]
        for e, (qn, vv) in zip(f['etapas'], exp):
            if e['quantidade'] != qn or not igual(e['valor'], vv): falha(f"funil {e['nome']}: {e['quantidade']}/{e['valor']} x {qn}/{vv}")
        if not igual(f['faltaConverter'], exp[0][1]-exp[1][1]): falha('falta converter')
    elif tipo == 'desembolso':
        if not conf_filtros(f['filtros'], f['municipio']): return
        ctd, dsb = soma(con, lambda r: r['valorContratado']), soma(con, lambda r: r.get('valorLiberado'))
        if f['contratos'] != len(con): falha(f"contratos {f['contratos']} x {len(con)}")
        if not igual(f['contratado'], ctd): falha(f"contratado {f['contratado']} x {ctd}")
        if not igual(f['desembolsado'], dsb): falha(f"desembolsado {f['desembolsado']} x {dsb}")
        if not igual(f['aDesembolsar'], max(0, ctd - dsb)): falha('a desembolsar')
    elif tipo == 'componente':
        it = f['itens'][0]
        if it['chave'] != extra['chave']: falha(f"componente errado: {it['chave']} x {extra['chave']}"); return
        ie = it['itens'][0]
        if not conf_filtros(ie['filtros'], ie.get('municipio')): return
        cc = com_comp(uni, extra['chave'])
        if ie['propostas'] != len(cc): falha(f"componente {extra['chave']}: {ie['propostas']} x {len(cc)} propostas")
        if not igual(ie['valor'], soma(cc, lambda r: val(r, vis))): falha(f"componente {extra['chave']}: valor")
    elif tipo in ('ranking', 'listagem'):
        if f.get('tipo') != tipo:
            falha(f"tipo de resposta {f.get('tipo')} x {tipo}"); return
        if f.get('dimensao') != extra['dim']:
            falha(f"dimensão {f.get('dimensao')} x {extra['dim']}"); return
        met = extra.get('metrica', 'valor')
        if tipo == 'ranking' and f.get('metrica') != met: falha(f"métrica {f.get('metrica')} x {met}")
        # o ranking ignora o filtro da própria dimensão
        s2 = dict(s)
        if extra['dim'] in ('uf', 'regiao'): s2.pop('uf', None); s2.pop('regiao', None)
        if extra['dim'] == 'ano': s2.pop('ano', None)
        if extra['dim'] == 'tipologia': s2.pop('modo', None)
        if extra['dim'] == 'municipio': s2.pop('municipio', None)
        rec2 = recorte(s2); uni2 = selec(rec2) if vis == 'selecionado' else contr(rec2)
        if met == 'entrega': uni2 = com_comp(uni2, extra['chave'])
        chave = CHAVE_DIM[extra['dim']]
        grupos = collections.OrderedDict()
        for r in uni2: grupos.setdefault(chave(r), []).append(r)
        linhas = []
        for k, lst in grupos.items():
            if met == 'valor': v = soma(lst, lambda r: val(r, vis))
            elif met == 'propostas': v = len({chave_proposta(r) for r in lst})
            else: v = soma(lst, lambda r: val(r, vis))
            if v > 0: linhas.append((k, v))
        linhas.sort(key=lambda kv: -kv[1])
        got = f['linhas']
        if tipo == 'listagem':
            if f['itens'] != len(linhas): falha(f"itens {f['itens']} x {len(linhas)}")
            esperado = dict(linhas); obtido = {l['chave']: l['valor'] for l in got}
            if set(esperado) != set(obtido): falha(f"conjunto difere: faltam {sorted(set(esperado)-set(obtido))[:3]} sobram {sorted(set(obtido)-set(esperado))[:3]}"); return
            for k, v in esperado.items():
                if not igual(obtido[k], v): falha(f"{k}: {obtido[k]} x {v}")
            if not igual(f['total'], sum(esperado.values())): falha(f"total {f['total']} x {sum(esperado.values())}")
            return
        if not igual(f['total'], sum(v for _, v in linhas)):
            falha(f"total do ranking {f['total']} x {sum(v for _, v in linhas)}")
        if len(got) > len(linhas):
            falha(f"linhas demais: {len(got)} x {len(linhas)} | resposta={[(l.get('id'), l['valor']) for l in got[:4]]} | esperado={linhas[:4]}"); return
        for i, l in enumerate(got):
            if not igual(l['valor'], linhas[i][1]):
                falha(f"posição {i+1}: {l.get('id')}={l['valor']} x {linhas[i][0]}={linhas[i][1]}")
            elif l.get('id', l['chave']) != linhas[i][0]:
                empatados = [k for k, v in linhas if igual(v, linhas[i][1])]
                if l.get('id', l['chave']) not in empatados:
                    falha(f"chave na posição {i+1}: {l.get('id')} x {linhas[i][0]}")

def main():
    Q = monta()
    dest = os.environ.get('AUD_TMP') or tempfile.mkdtemp()
    json.dump([q[0] for q in Q], open(f'{dest}/aud_q.json', 'w'))
    subprocess.run(['node', os.path.join(AQUI, 'f_assistente_runner.js'), f'{dest}/aud_q.json', f'{dest}/aud_r.json', RAIZ + '/index.html'], check=True)
    R = json.load(open(f'{dest}/aud_r.json'))
    print('erros de página:', R['erros'])
    falhas = []
    for (q, tipo, s, extra), resp in zip(Q, R['res']):
        verificar(q, tipo, s, extra, resp, falhas)
    por = collections.Counter(q[1] for q in Q)
    print('perguntas:', len(Q), dict(por))
    print('falhas:', len(falhas))
    for q, m in falhas[:60]: print(' -', q, '=>', m)
    json.dump(falhas, open(f'{dest}/aud_falhas.json','w'), ensure_ascii=False, indent=1)
    return 1 if falhas else 0
sys.exit(main())
