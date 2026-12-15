"""Consistência interna da planilha de referência do Avançar Cidades.

Confere o vínculo entre a BASEDEDADOS e a aba Classificação, que é feito pelo
NÚMERO DA PROPOSTA (nunca pela posição da linha):
  - toda proposta do programa na BASEDEDADOS tem linha na Classificação;
  - toda linha da Classificação aponta para uma proposta que existe;
  - nenhuma proposta repetida; tipologia dentro da lista prevista.

Uso: python3 verificar.py dados/projeto_avancar_cidades_INDICADORES.xlsx
"""
import sys, unicodedata, openpyxl

TIPO = "Avançar Cidades"
TIPOLOGIAS = {"Qualificação viária", "Sistema viário estrutural",
              "Qualificação viária e mobilidade ativa", "Qualificação viária com estudos e planos",
              "Transporte público coletivo", "Estudos, projetos e planos"}

def n(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())

wb = openpyxl.load_workbook(sys.argv[1], read_only=True, data_only=True)
b = list(wb["BASEDEDADOS"].iter_rows(values_only=True))
h = [n(c) for c in b[1]]
ip, it = h.index("proposta"), h.index("tipo")
base = {str(r[ip]).strip(): i for i, r in enumerate(b[2:], start=3)
        if r[it] and str(r[it]).strip() == TIPO and r[ip]}

c = list(wb["Classificação"].iter_rows(values_only=True))
hc = [n(x) for x in c[4]]
ck, ct, cs = hc.index("proposta (chave)"), hc.index("tipologia"), hc.index("situacao da classificacao")
problemas, vistos, situacoes = [], {}, {}
for i, r in enumerate(c[5:], start=6):
    k = str(r[ck]).strip() if r[ck] else None
    if not k or n(k) == "total": continue
    if k in vistos: problemas.append(f"Classificação L{i}: proposta {k} repetida (já na L{vistos[k]})")
    vistos[k] = i
    if k not in base: problemas.append(f"Classificação L{i}: proposta {k} não existe na BASEDEDADOS")
    if r[ct] not in TIPOLOGIAS: problemas.append(f"Classificação L{i}: tipologia {r[ct]!r} fora da lista")
    situacoes[r[cs]] = situacoes.get(r[cs], 0) + 1
for k, linha in base.items():
    if k not in vistos: problemas.append(f"BASEDEDADOS L{linha}: proposta {k} sem linha na Classificação")

print(f"propostas do programa na base: {len(base)} · linhas na Classificação: {len(vistos)}")
print("situação da classificação:", situacoes)
for p in problemas: print(" -", p)
print("problemas:", len(problemas))
sys.exit(1 if problemas else 0)
