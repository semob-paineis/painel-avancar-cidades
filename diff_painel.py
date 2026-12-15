"""Compara dois dados.json pelo modelo do painel (só o que entra na tela)."""
import json, sys
a, b = (json.load(open(p)) for p in sys.argv[1:3])
def idx(d): return {(r['proposta'] and str(r['proposta']).split()[0] or '', r['municipio'], (r['empreendimento'] or '')[:50], r['item']): r for r in d['registros'] if r['noEscopo']}
A, B = idx(a), idx(b)
print('--- TOTAIS (antes -> depois)')
def tot(d):
    rs = [r for r in d['registros'] if r['noEscopo']]
    return {'no_escopo': len(rs), 'municipios': len({(r['uf'], r['municipio']) for r in rs}), 'alertas': sum(1 for r in rs if r['alertas'])}
ta, tb = tot(a), tot(b)
for k in ta: print(f'  {k:14} {ta[k]} -> {tb[k]}', '' if ta[k] == tb[k] else '<<<')
print('--- NOVOS', len(set(B) - set(A)))
for k in sorted(set(B) - set(A)): r = B[k]; print('  +', r['uf'], r['municipio'], '|', (r['empreendimento'] or '')[:60], '|', r['item'], '|', r['situacao'], '| apoio', r['apoio'], 'contr', r['valorContratado'])
print('--- SAÍRAM', len(set(A) - set(B)))
for k in sorted(set(A) - set(B)): r = A[k]; print('  -', r['uf'], r['municipio'], '|', (r['empreendimento'] or '')[:60], '|', r['item'], '|', r['situacao'], '| apoio', r['apoio'])
print('--- ALTERADOS')
campos = ['situacao', 'execucao', 'apoio', 'valorContratado', 'migrado', 'categoria', 'modo', 'tipologia', 'proponente', 'ano', 'unidades', 'km', 'alertas', 'etapa']
for k in sorted(set(A) & set(B)):
    d = [(c, A[k].get(c), B[k].get(c)) for c in campos if A[k].get(c) != B[k].get(c)]
    if A[k].get('entregas') != B[k].get('entregas'): d.append(('entregas', '…', '…'))
    if d: r = B[k]; print('  ~', r['uf'], r['municipio'], '|', (r['empreendimento'] or '')[:46], '|', d)
