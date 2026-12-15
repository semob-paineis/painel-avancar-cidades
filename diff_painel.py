"""Compara dois dados.json do painel Avançar Cidades (antes x depois da
atualização) pelo número da proposta: totais, propostas novas, que saíram e
campos alterados. Apoio ao relatório de alterações da rotina semanal.

Uso: python3 diff_painel.py dados_anterior.json dados.json
"""
import json, sys

a, b = (json.load(open(p, encoding="utf-8")) for p in sys.argv[1:3])

def idx(d):
    return {(r.get("proposta") or f"linha {r['id']}"): r for r in d["registros"] if r["noEscopo"]}

def tot(d):
    rs = [r for r in d["registros"] if r["noEscopo"]]
    con = [r for r in rs if r["etapa"] == "contratado"]
    return {"propostas": len(rs), "contratadas": len(con),
            "municipios": len({(r["uf"], r["municipio"]) for r in rs}),
            "apoio": round(sum(r["apoio"] for r in rs), 2),
            "contratado": round(sum(r["valorContratado"] for r in con), 2),
            "desembolsado": round(sum(r.get("valorLiberado") or 0 for r in con), 2),
            "com_alerta": sum(1 for r in rs if r["alertas"])}

A, B = idx(a), idx(b)
print("--- TOTAIS (antes -> depois)")
ta, tb = tot(a), tot(b)
for k in ta: print(f"  {k:14} {ta[k]} -> {tb[k]}", "" if ta[k] == tb[k] else "<<<")
print("--- NOVAS", len(set(B) - set(A)))
for k in sorted(set(B) - set(A)):
    r = B[k]; print("  +", k, r["uf"], r["municipio"], "|", (r["empreendimento"] or "")[:60], "|",
                    r["situacao"], "| apoio", r["apoio"], "| tipologia", r["tipologia"])
print("--- SAÍRAM", len(set(A) - set(B)))
for k in sorted(set(A) - set(B)):
    r = A[k]; print("  -", k, r["uf"], r["municipio"], "|", (r["empreendimento"] or "")[:60], "|", r["situacao"])
print("--- ALTERADAS")
campos = ["situacao", "execucao", "etapa", "apoio", "valorContratado", "valorLiberado", "contrapartida",
          "tipologia", "componentes", "faixa", "situacaoClassificacao", "proponente", "agente",
          "rotuloAno", "dataAssinatura", "alertas"]
for k in sorted(set(A) & set(B)):
    d = [(c, A[k].get(c), B[k].get(c)) for c in campos if A[k].get(c) != B[k].get(c)]
    if d: r = B[k]; print("  ~", k, r["uf"], r["municipio"], "|", d)
