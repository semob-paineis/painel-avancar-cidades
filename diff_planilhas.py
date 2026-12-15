"""Compara duas versões da planilha de referência (BASEDEDADOS do programa e
aba Classificação) pelo número da proposta. Apoio ao relatório de alterações
da rotina semanal.

Uso: python3 diff_planilhas.py <planilha_anterior.xlsx> <planilha_nova.xlsx>
"""
import sys, openpyxl

TIPO = "Avançar Cidades"

def ler(path, aba, hdr, chave, filtro=None):
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True)[aba]
    rows = list(ws.iter_rows(values_only=True))
    h = [str(c).strip() if c is not None else "" for c in rows[hdr - 1]]
    out = {}
    for i, r in enumerate(rows[hdr:], start=hdr + 1):
        d = dict(zip(h, r))
        if filtro and not filtro(d): continue
        k = str(d.get(chave) or "").strip()
        if k and k.lower() != "total": out[k] = (i, d)
    return h, out

def comparar(a, b, aba, hdr, chave, filtro=None, rotulo=("UF", "Município Principal")):
    ha, A = ler(a, aba, hdr, chave, filtro); hb, B = ler(b, aba, hdr, chave, filtro)
    print(f"\n### {aba}: {len(A)} -> {len(B)} propostas | colunas novas {sorted(set(hb) - set(ha))} "
          f"removidas {sorted(set(ha) - set(hb))}")
    for k in sorted(set(B) - set(A)):
        d = B[k][1]; print(f" NOVA  {k} L{B[k][0]} {[d.get(c) for c in rotulo]}")
    for k in sorted(set(A) - set(B)):
        d = A[k][1]; print(f" SAIU  {k} L{A[k][0]} {[d.get(c) for c in rotulo]}")
    for k in sorted(set(A) & set(B)):
        da, db = A[k][1], B[k][1]
        difs = [(c, da.get(c), db.get(c)) for c in hb if c in da and da.get(c) != db.get(c)]
        if difs:
            print(f" ALT   {k} L{A[k][0]}->L{B[k][0]} " +
                  str([(c, str(p)[:28], str(q)[:28]) for c, p, q in difs][:8]))

if __name__ == "__main__":
    a, b = sys.argv[1:3]
    comparar(a, b, "BASEDEDADOS", 2, "Proposta", lambda d: str(d.get("Tipo") or "").strip() == TIPO)
    comparar(a, b, "Classificação", 5, "Proposta (chave)", rotulo=("UF", "Município"))
