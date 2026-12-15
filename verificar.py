"""Consistência interna da planilha: vínculos de Indicadores de Obra com a BASEDEDADOS."""
import sys, re, openpyxl, unicodedata
def n(s): return re.sub(r'\s+', ' ', unicodedata.normalize('NFKD', str(s or '')).encode('ascii','ignore').decode().lower()).strip()
wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
b = list(wb['BASEDEDADOS'].iter_rows(values_only=True)); h = [str(c).strip() if c else '' for c in b[1]]
ci = {k: h.index(k) for k in ('UF', 'Município Principal', 'Empreendimento', 'Tipo')}
ind = list(wb['Indicadores de Obra'].iter_rows(values_only=True)); hi = [str(c).strip() if c else '' for c in ind[4]]
cl = hi.index('Linha(s) na BASEDEDADOS'); cu = hi.index('UF'); ce = [i for i, x in enumerate(hi) if x.startswith('Empreendimento')][0]
ruins = 0
for i, r in enumerate(ind[5:], start=6):
    if r[cl] in (None, '') or not r[cu]: continue
    ls = [int(x) for x in re.findall(r'\d+', str(r[cl]))]
    okl = []
    for L in ls:
        row = b[L-1]
        okl.append(n(row[ci['UF']]) == n(r[cu]) and (n(r[ce])[:25] in n(row[ci['Empreendimento']]) or n(row[ci['Empreendimento']])[:25] in n(r[ce])))
    if not all(okl):
        ruins += 1
        print(f"L{i} {r[cu]} {str(r[ce])[:45]!r} vínculo {ls} -> " + ' | '.join(f"{b[L-1][ci['UF']]} {str(b[L-1][ci['Empreendimento']])[:35]}" for L in ls))
print('vínculos que não casam:', ruins)
