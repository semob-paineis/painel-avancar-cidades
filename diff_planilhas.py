"""Compara duas versões da planilha (BASEDEDADOS e Indicadores de Obra) por chave de linha."""
import sys, difflib, openpyxl
def ler(path, aba, hdr=2, chave=None):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True)[aba]
    rows = list(ws.iter_rows(values_only=True))
    h = [str(c).strip() if c is not None else '' for c in rows[hdr-1]]
    out = []
    for i, r in enumerate(rows[hdr:], start=hdr+1):
        if all(c is None for c in r): continue
        out.append((i, dict(zip(h, r))))
    return h, out
def chv(d, cols): return tuple(str(d.get(c) if d.get(c) is not None else '').strip()[:60] for c in cols)
def comparar(a, b, aba, hdr, cols):
    ha, ra = ler(a, aba, hdr); hb, rb = ler(b, aba, hdr)
    print(f"\n### {aba}: {len(ra)} -> {len(rb)} linhas | colunas novas {sorted(set(hb)-set(ha))} removidas {sorted(set(ha)-set(hb))}")
    ka = [chv(d, cols) for _, d in ra]; kb = [chv(d, cols) for _, d in rb]
    sm = difflib.SequenceMatcher(None, ka, kb, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == 'equal':
            for x, y in zip(range(i1, i2), range(j1, j2)):
                da, db = ra[x][1], rb[y][1]
                difs = [(c, da.get(c), db.get(c)) for c in hb if c in da and da.get(c) != db.get(c)]
                if difs: print(f" ALT  L{ra[x][0]}->L{rb[y][0]} {ka[x][2:4]} {[(c, str(p)[:28], str(q)[:28]) for c, p, q in difs][:7]}")
        else:
            for x in range(i1, i2): print(f" SAIU L{ra[x][0]} {ka[x]}")
            for y in range(j1, j2): print(f" NOVA L{rb[y][0]} {kb[y]}")
if __name__ == '__main__':
    a, b = sys.argv[1:3]
    comparar(a, b, 'BASEDEDADOS', 2, ['Proposta', 'Tipo', 'UF', 'Município Principal', 'Empreendimento', 'Item'])
    comparar(a, b, 'Indicadores de Obra', 5, ['ID Governa', 'UF', 'Município', 'Empreendimento (BASEDEDADOS)'])
