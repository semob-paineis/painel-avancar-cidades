#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
================================================================================
 GERAR_DADOS.PY — Camada de dados do Painel Avançar Cidades (Novo PAC)
 Ministério das Cidades / Secretaria Nacional de Mobilidade — SEMOB
================================================================================

O QUE ESTE SCRIPT FAZ
---------------------
Lê a planilha de referência do Avançar Cidades e produz a camada de dados do
painel:

    Excel (aba BASEDEDADOS  +  aba Classificação)
        |
        v
    gerar_dados.py          <-- mapeamento de colunas + regras de negócio
        |
        +--> dados.json                       (consumo via servidor HTTP)
        +--> assets/js/dados-embutido.js      (consumo via file:// , duplo clique)
        |
        v
    index.html

PRINCÍPIO ADOTADO
-----------------
O script NÃO pré-calcula os indicadores do painel. Ele entrega a base
normalizada (registros) + metadados. Toda agregação é feita no navegador,
em função dos filtros ativos.

CLASSIFICAÇÃO PELO VALOR DO INVESTIMENTO (decisão SEMOB de 15/12/2026)
---------------------------------------------------------------------
A base não traz quantitativos físicos do Avançar Cidades (km, m², un.).
Por isso o painel mede o investimento, e não a quantidade física:
  - TIPOLOGIA: cada proposta entra com o valor integral em UMA tipologia
    (aba Classificação, coluna "Tipologia"). Somam 100% sem repetição.
  - COMPONENTES: escopos citados (pavimentação, drenagem, calçadas...).
    Marcadores NÃO aditivos: uma proposta pode ter vários.
  - FAIXA DE INVESTIMENTO: porte da proposta pelo Apoio (calculado aqui).

A aba Classificação liga-se à BASEDEDADOS pelo NÚMERO DA PROPOSTA, nunca pela
posição da linha: inserir linhas na base não desloca a classificação. Proposta
nova, ainda sem linha na Classificação, recebe uma classificação automática
(mesmas regras de palavras-chave da planilha) e um alerta para validação.

ONDE MEXER QUANDO A PLANILHA MUDAR
----------------------------------
Somente no bloco "1. MAPEAMENTO DA PLANILHA". As regras do programa estão no
bloco 2; os textos institucionais, no bloco 3.

COMO USAR
---------
    pip install openpyxl
    python gerar_dados.py
    python gerar_dados.py --planilha dados/minha_planilha.xlsx
    python gerar_dados.py --mock          # gera base fictícia (sem Excel)

================================================================================
"""

import argparse
import json
import os
import random
import re
import sys
import unicodedata
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
    FUSO = ZoneInfo("America/Sao_Paulo")
except ImportError:  # Python < 3.9
    from datetime import timezone, timedelta
    FUSO = timezone(timedelta(hours=-3))


# =============================================================================
#  1. MAPEAMENTO DA PLANILHA  —  ÚNICO BLOCO A AJUSTAR QUANDO A BASE MUDAR
# =============================================================================

PLANILHA_PADRAO = "dados/projeto_avancar_cidades_INDICADORES.xlsx"

ABA_BASE = "BASEDEDADOS"     # cópia integral da BASE GERAL do BD Novo PAC
LINHA_CABECALHO = 2
LINHA_PRIMEIRO_DADO = 3

# Chave interna do painel  ->  título da coluna na planilha (comparação sem
# acento, sem caixa e sem espaços extras).
COLUNAS = {
    "proposta":        "Proposta",
    "anoProposta":     "Ano Proposta",
    "tci":             "TCI",
    "contrato":        "Contrato",
    "tipo":            "Tipo",
    "uf":              "UF",
    "regiao":          "Região",
    "proponente":      "Proponente",
    "tipoProponente":  "Tipo de Proponente",
    "municipio":       "Município Principal",
    "agente":          "Agente Financeiro",
    "programa":        "Programa",
    "empreendimento":  "Empreendimento",
    "fonte":           "Fonte",
    "apoio":           "Apoio",
    "contrapartida":   "Contrapartida",
    "situacao":        "Situação Contrato",
    "dataAssinatura":  "Data assinatura",
    "execucao":        "Situação da execução",
    "valorContratado": "Valor contratado",
    "valorLiberado":   "Valor liberado/desembolsado",
    "observacoes":     "Observações",
    "portaria":        "Portaria",
    "anoPortaria":     "Ano portaria",
    "processoSei":     "Processo SEI",
}
COLUNAS_OBRIGATORIAS = ["proposta", "tipo", "uf", "situacao", "apoio", "valorContratado"]

# Aba de classificação (uma linha por proposta, chave = nº da proposta).
ABA_CLASSIFICACAO = "Classificação"
LINHA_CABECALHO_CL = 5
LINHA_PRIMEIRO_DADO_CL = 6
CL_CHAVE = "Proposta (chave)"
CL_TIPOLOGIA = "Tipologia"
CL_CRITERIO = "Critério da classificação"
CL_SITUACAO = "Situação da classificação"


# =============================================================================
#  2. REGRAS DE NEGÓCIO  —  estáveis, revisar apenas em mudança de conceito
# =============================================================================

# Recorte do painel: coluna "Tipo" da BASE GERAL.
TIPOS_NO_ESCOPO = ["Avançar Cidades"]

# Situação do contrato -> etapa do funil (mesma convenção dos demais painéis).
SITUACAO_PARA_ETAPA = {
    "Contratada":                 "contratado",
    "Contratação parcial":        "contratado",
    "Em licitação":               "contratado",
    "Em andamento":               "contratado",
    "Concluído":                  "contratado",
    "Em ação preparatória":       "aContratar",
    "Desistência":                "desistencia",
    "Cancelada":                  "desistencia",
    "Habilitada":                 "habilitada",
    "Desistência da Habilitação": "desistenciaHabilitacao",
}
ETAPAS_SELECIONADAS = ["contratado", "aContratar", "desistencia"]

# Tipologias (classificação exclusiva). A ordem é a de exibição.
TIPOLOGIAS = [
    "Qualificação viária",
    "Sistema viário estrutural",
    "Qualificação viária e mobilidade ativa",
    "Qualificação viária com estudos e planos",
    "Transporte público coletivo",
    "Estudos, projetos e planos",
]

# Componentes (marcadores não aditivos): chave, rótulo, grupo, termos do nome.
COMPONENTES = [
    ("pavimentacao", "Pavimentação e recapeamento", "Obras viárias", r"paviment|asfalt|cbuq|calcament|recape|pav,"),
    ("drenagem",     "Drenagem",                    "Obras viárias", r"drenag|pluvia"),
    ("sinalizacao",  "Sinalização viária",          "Obras viárias", r"sinaliz"),
    ("iluminacao",   "Iluminação",                  "Obras viárias", r"ilumina"),
    ("estruturais",  "Obras estruturais (anel, duplicação, OAE)", "Obras viárias", r"anel viario|duplica|obras de artes?|eixos estruturantes"),
    ("calcadas",     "Calçadas e acessibilidade",   "Pedestres, ciclistas e transporte coletivo", r"calcada|acessib"),
    ("ativa",        "Mobilidade ativa (ciclovia / TNM)", "Pedestres, ciclistas e transporte coletivo", r"ciclo|nao motoriz|mobilidade ativa"),
    ("coletivo",     "Transporte público coletivo", "Pedestres, ciclistas e transporte coletivo", r"transporte publico"),
    ("estudos",      "Estudos, projetos e planos",  "Planejamento", r"estudo|projeto|plano de mobilidade"),
]

# Faixas de investimento, pelo Apoio (limite superior inclusivo, em R$).
FAIXAS = [
    ("Até R$ 10 mi",        10_000_000),
    ("R$ 10 a 30 mi",       30_000_000),
    ("R$ 30 a 100 mi",     100_000_000),
    ("Acima de R$ 100 mi",  None),
]

ROTULO_SEM_ANO = "Sem ano"


def faixa_de(apoio):
    for rotulo, teto in FAIXAS:
        if teto is None or apoio <= teto:
            return rotulo
    return FAIXAS[-1][0]


def tipologia_automatica(nome):
    """Plano B, idêntico ao da planilha, para proposta ainda sem classificação.
    A mais específica vence: estudos/planos > mobilidade ativa > estrutural."""
    n = normalizar(nome)
    if re.search(r"estudo|projeto|plano de mobilidade", n):
        return TIPOLOGIAS[3], "Automática: nome cita estudos, projetos ou plano."
    if re.search(r"nao motoriz|ciclo|transporte publico", n):
        return TIPOLOGIAS[2], "Automática: nome cita transporte não motorizado, ciclovia ou transporte público."
    if re.search(r"anel viario|duplica", n):
        return TIPOLOGIAS[1], "Automática: nome cita anel viário ou duplicação."
    return TIPOLOGIAS[0], "Automática: qualificação viária, pavimentação e/ou drenagem."


def componentes_de(nome):
    n = normalizar(nome)
    return [c[0] for c in COMPONENTES if re.search(c[3], n)]


# =============================================================================
#  3. TEXTOS INSTITUCIONAIS  —  editar aqui, não no HTML
# =============================================================================

TEXTOS = {
    "tituloPainel": "Painel de Monitoramento — Avançar Cidades",
    "programa": "Novo PAC · Avançar Cidades · Mobilidade Urbana",
    "subtitulo": "Qualificação viária e mobilidade urbana nos municípios",
    "orgao": "Secretaria Nacional de Mobilidade — SEMOB",
    "resumo": [
        "O programa Avançar Cidades – Mobilidade Urbana financia, com recursos do "
        "FGTS (Pró-Transporte), intervenções de qualificação viária, mobilidade "
        "ativa, transporte coletivo e estudos e planos de mobilidade, propostas "
        "pelos municípios e operadas pelos agentes financeiros (CAIXA, BRDE e "
        "agências de fomento).",

        "A carteira acompanhada percorre seleção, contratação e desembolso. O "
        "painel mede o que o investimento entrega pelo valor: cada proposta é "
        "classificada em uma tipologia, por faixa de investimento e pelos "
        "componentes citados no seu escopo, e acompanhada até o desembolso.",
    ],
    "fonte": "Elaboração: Ministério das Cidades / SEMOB — Coordenação de Monitoramento. "
             "Base: BD Novo PAC Unificado (BASE GERAL) e planilha de referência do Avançar Cidades.",
    "aviso": "Documento de trabalho para uso interno. Valores sujeitos a "
             "revisão conforme atualização da base. Classificação por tipologia "
             "sujeita a validação da SEMOB.",
}


# =============================================================================
#  4. UTILITÁRIOS
# =============================================================================

def log(nivel, msg):
    prefixo = {"ok": "[OK]   ", "info": "[INFO] ", "erro": "[ERRO] ", "aviso": "[AVISO]"}
    print(f"  {prefixo.get(nivel, '')} {msg}")


def normalizar(t):
    if t is None:
        return ""
    t = unicodedata.normalize("NFKD", str(t))
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", t).strip().lower()


SITUACAO_CANONICA = {normalizar(k): k for k in SITUACAO_PARA_ETAPA}


def texto(valor):
    if valor is None:
        return None
    if isinstance(valor, str):
        v = valor.replace("​", "").replace("\xa0", " ").strip()
        return v or None
    return valor


def numero(valor):
    if isinstance(valor, bool):
        return 0.0
    if isinstance(valor, (int, float)):
        return float(valor)
    if isinstance(valor, str):
        v = valor.replace("​", "").strip()
        if "," in v:
            v = v.replace(".", "").replace(",", ".")
        try:
            return float(v)
        except ValueError:
            return 0.0
    return 0.0


def numero_ou_nada(valor):
    if isinstance(valor, (int, float)) and not isinstance(valor, bool):
        return float(valor)
    if isinstance(valor, str):
        try:
            return float(valor.strip().replace(",", "."))
        except ValueError:
            return None
    return None


NOME_DA_UF = {
    "AC": "Acre", "AL": "Alagoas", "AM": "Amazonas", "AP": "Amapá", "BA": "Bahia",
    "CE": "Ceará", "DF": "Distrito Federal", "ES": "Espírito Santo", "GO": "Goiás",
    "MA": "Maranhão", "MG": "Minas Gerais", "MS": "Mato Grosso do Sul",
    "MT": "Mato Grosso", "PA": "Pará", "PB": "Paraíba", "PE": "Pernambuco",
    "PI": "Piauí", "PR": "Paraná", "RJ": "Rio de Janeiro",
    "RN": "Rio Grande do Norte", "RO": "Rondônia", "RR": "Roraima",
    "RS": "Rio Grande do Sul", "SC": "Santa Catarina", "SE": "Sergipe",
    "SP": "São Paulo", "TO": "Tocantins",
}


def municipio_limpo(nome, uf):
    """'Gaspar, Santa Catarina' -> 'Gaspar' (a UF já está na coluna ao lado)."""
    if not nome:
        return nome
    sufixo = ", " + NOME_DA_UF.get((uf or "").strip().upper(), "\0")
    return nome[: -len(sufixo)].strip() if nome.endswith(sufixo) else nome


def ano_portaria(valor):
    achados = [int(a) for a in re.findall(r"(?:19|20)\d{2}", str(valor or ""))]
    if not achados:
        return None, ROTULO_SEM_ANO
    ano = max(achados)
    return ano, str(ano)


def iso(valor):
    return valor.date().isoformat() if isinstance(valor, datetime) else None


def titulos_da_linha(ws, linha):
    t = {}
    for c in range(1, ws.max_column + 1):
        n = normalizar(ws.cell(linha, c).value)
        if n and n not in t:
            t[n] = c
    return t


# =============================================================================
#  5. LEITURA DA PLANILHA
# =============================================================================

def ler_classificacao(wb):
    """Proposta -> {tipologia, criterio, componentes, situacao}."""
    if ABA_CLASSIFICACAO not in wb.sheetnames:
        log("aviso", f"Aba '{ABA_CLASSIFICACAO}' não encontrada — todas as propostas "
                     f"receberão classificação automática.")
        return {}
    ws = wb[ABA_CLASSIFICACAO]
    tit = titulos_da_linha(ws, LINHA_CABECALHO_CL)
    col = lambda t: tit.get(normalizar(t))
    c_chave, c_tip = col(CL_CHAVE), col(CL_TIPOLOGIA)
    if not c_chave or not c_tip:
        raise SystemExit(f"Aba '{ABA_CLASSIFICACAO}': colunas '{CL_CHAVE}' e '{CL_TIPOLOGIA}' são obrigatórias.")
    c_comp = {c[0]: col(c[1]) for c in COMPONENTES}
    faltam = [c[1] for c in COMPONENTES if not c_comp[c[0]]]
    if faltam:
        log("aviso", "Componentes sem coluna na aba Classificação: " + ", ".join(faltam))
    out = {}
    for r in range(LINHA_PRIMEIRO_DADO_CL, ws.max_row + 1):
        chave = texto(ws.cell(r, c_chave).value)
        if not chave or normalizar(chave) == "total":
            continue
        chave = str(chave).strip()
        if chave in out:
            log("aviso", f"Proposta {chave} repetida na aba Classificação (linha {r}); vale a primeira.")
            continue
        tip = texto(ws.cell(r, c_tip).value)
        if tip and tip not in TIPOLOGIAS:
            log("aviso", f"Classificação linha {r}: tipologia '{tip}' fora da lista — ignorada.")
            tip = None
        comps = [k for k, c in c_comp.items() if c and normalizar(ws.cell(r, c).value) == "sim"]
        out[chave] = {
            "tipologia": tip,
            "criterio": texto(ws.cell(r, col(CL_CRITERIO)).value) if col(CL_CRITERIO) else None,
            "componentes": comps,
            "situacao": texto(ws.cell(r, col(CL_SITUACAO)).value) if col(CL_SITUACAO) else None,
        }
    return out


def ler_registros(caminho):
    import openpyxl

    if not os.path.exists(caminho):
        raise SystemExit(f"Planilha não encontrada: {caminho}")
    wb = openpyxl.load_workbook(caminho, data_only=True)
    if ABA_BASE not in wb.sheetnames:
        raise SystemExit(f"Aba '{ABA_BASE}' não encontrada. Abas: {', '.join(wb.sheetnames)}")
    ws = wb[ABA_BASE]

    tit = titulos_da_linha(ws, LINHA_CABECALHO)
    idx, faltando = {}, []
    for chave, t in COLUNAS.items():
        c = tit.get(normalizar(t))
        if c:
            idx[chave] = c
        else:
            faltando.append(f"{chave} ('{t}')")
    if faltando:
        log("aviso", f"{len(faltando)} coluna(s) não localizada(s): {', '.join(faltando)}")
    criticas = [c for c in COLUNAS_OBRIGATORIAS if c not in idx]
    if criticas:
        raise SystemExit(f"Colunas obrigatórias ausentes: {', '.join(criticas)}.")

    classificacao = ler_classificacao(wb)

    def cel(linha, chave):
        c = idx.get(chave)
        return ws.cell(linha, c).value if c else None

    registros, usadas = [], set()
    for r in range(LINHA_PRIMEIRO_DADO, ws.max_row + 1):
        tipo, uf = texto(cel(r, "tipo")), texto(cel(r, "uf"))
        if not tipo and not uf:
            continue
        no_escopo = tipo in TIPOS_NO_ESCOPO
        if not no_escopo:
            continue  # o painel só carrega o programa; a base inteira fica na planilha

        situacao = texto(cel(r, "situacao"))
        situacao = SITUACAO_CANONICA.get(normalizar(situacao), situacao)
        ano, rotulo = ano_portaria(cel(r, "anoPortaria"))
        proposta = str(texto(cel(r, "proposta")) or "").strip() or None
        apoio = numero(cel(r, "apoio"))

        reg = {
            "id": r,
            "proposta": proposta,
            "anoProposta": texto(cel(r, "anoProposta")),
            "tci": texto(cel(r, "tci")),
            "contrato": texto(cel(r, "contrato")),
            "tipo": tipo,
            "programa": texto(cel(r, "programa")),
            "uf": uf,
            "regiao": texto(cel(r, "regiao")),
            "municipio": municipio_limpo(texto(cel(r, "municipio")), uf),
            "proponente": texto(cel(r, "proponente")),
            "tipoProponente": texto(cel(r, "tipoProponente")),
            "agente": texto(cel(r, "agente")),
            "fonte": texto(cel(r, "fonte")),
            "empreendimento": texto(cel(r, "empreendimento")),
            "situacao": situacao,
            "etapa": SITUACAO_PARA_ETAPA.get(situacao),
            "execucao": texto(cel(r, "execucao")),
            "apoio": apoio,
            "contrapartida": numero(cel(r, "contrapartida")),
            "valorContratado": numero(cel(r, "valorContratado")),
            "valorLiberado": numero(cel(r, "valorLiberado")),
            "anoPortaria": ano,
            "rotuloAno": rotulo,
            "portaria": texto(cel(r, "portaria")),
            "dataAssinatura": iso(cel(r, "dataAssinatura")),
            "processoSei": texto(cel(r, "processoSei")),
            "observacoes": texto(cel(r, "observacoes")),
            "noEscopo": True,
            "faixa": faixa_de(apoio),
            # Compatibilidade com os componentes herdados do painel GMC:
            # não há quantitativos físicos nem migrados neste programa.
            "km": 0.0, "unidades": 0.0, "entregas": None, "migrado": False,
        }
        # Número solto em Observações não tem significado documentado: fica fora
        # do painel (alerta "numeroEmObservacoes" registra a ocorrência).
        obs_numerica = reg["observacoes"] is not None and numero_ou_nada(reg["observacoes"]) is not None
        if obs_numerica:
            reg["observacoes"] = None
            reg["_obsNumerica"] = True

        cl = classificacao.get(proposta) if proposta else None
        if cl and cl["tipologia"]:
            usadas.add(proposta)
            reg["tipologia"] = cl["tipologia"]
            reg["criterioTipologia"] = cl["criterio"]
            reg["componentes"] = cl["componentes"]
            reg["situacaoClassificacao"] = cl["situacao"] or "Não informada"
        else:
            tip, crit = tipologia_automatica(reg["empreendimento"])
            reg["tipologia"], reg["criterioTipologia"] = tip, crit
            reg["componentes"] = componentes_de(reg["empreendimento"])
            reg["situacaoClassificacao"] = "Automática (ETL)"
            if proposta in classificacao:
                usadas.add(proposta)
        reg["modo"] = reg["tipologia"]          # chave usada pelos componentes herdados
        reg["categoria"] = reg["execucao"] or "Não informada"
        reg["alertas"] = auditar(reg)
        reg.pop("_obsNumerica", None)
        registros.append(reg)

    sobras = sorted(set(classificacao) - usadas)
    if sobras:
        log("aviso", f"{len(sobras)} proposta(s) na aba Classificação sem registro do programa na "
                     f"BASEDEDADOS: {', '.join(sobras[:10])}{' ...' if len(sobras) > 10 else ''}")
    return registros, sobras


# =============================================================================
#  6. CONTROLE DE QUALIDADE DA BASE
# =============================================================================

ALERTAS = {
    "situacaoDesconhecida":   "Situação do contrato fora da lista prevista",
    "contratadaSemValor":     "Contratada sem valor contratado registrado",
    "valorAcimaApoio":        "Valor contratado maior que o apoio selecionado",
    "contratadoAbaixoApoio":  "Contratada com valor abaixo do apoio (contratação parcial?)",
    "liberadoAcimaContratado": "Desembolsado maior que o contratado",
    "semAnoPortaria":         "Sem ano de portaria",
    "semDataAssinatura":      "Contratada sem data de assinatura",
    "concluidaSemDesembolsoTotal": "Execução concluída com desembolso abaixo de 99%",
    "naoIniciadaComDesembolso": "Execução 'Não iniciada' com desembolso registrado",
    "numeroEmObservacoes":    "Número sem rótulo na coluna Observações",
    "classificacaoAutomatica": "Tipologia ainda não classificada na planilha (classificação automática)",
}


def auditar(reg):
    a = []
    contr, lib, apoio = reg["valorContratado"], reg["valorLiberado"], reg["apoio"]
    if not reg["situacao"] or reg["etapa"] is None:
        a.append("situacaoDesconhecida")
    if reg["etapa"] == "contratado" and contr <= 0:
        a.append("contratadaSemValor")
    if contr > apoio + 0.01:
        a.append("valorAcimaApoio")
    if reg["etapa"] == "contratado" and contr > 0 and contr < apoio - 0.01:
        a.append("contratadoAbaixoApoio")
    if lib > contr + 0.01:
        a.append("liberadoAcimaContratado")
    if reg["anoPortaria"] is None:
        a.append("semAnoPortaria")
    if reg["etapa"] == "contratado" and not reg["dataAssinatura"]:
        a.append("semDataAssinatura")
    if reg["execucao"] == "Concluído" and contr and lib / contr < 0.99:
        a.append("concluidaSemDesembolsoTotal")
    if reg["execucao"] == "Não iniciada" and lib > 0:
        a.append("naoIniciadaComDesembolso")
    if reg.get("_obsNumerica"):
        a.append("numeroEmObservacoes")
    if reg.get("situacaoClassificacao") == "Automática (ETL)":
        a.append("classificacaoAutomatica")
    return a


# =============================================================================
#  7. METADADOS E CONFERÊNCIA
# =============================================================================

def montar_meta(registros, origem, data_str, sobras=None):
    contratados = [r for r in registros if r["etapa"] == "contratado"]
    selecionados = [r for r in registros if r["etapa"] in ETAPAS_SELECIONADAS]
    contagem = {}
    for r in registros:
        for a in r["alertas"]:
            contagem[a] = contagem.get(a, 0) + 1
    anos = sorted({r["anoPortaria"] for r in registros if r["anoPortaria"]})
    sem_ano = any(r["anoPortaria"] is None for r in registros)
    situacoes_cl = {}
    for r in registros:
        situacoes_cl[r["situacaoClassificacao"]] = situacoes_cl.get(r["situacaoClassificacao"], 0) + 1

    return {
        "programa": "Avançar Cidades",
        "dataAtualizacao": data_str,
        "geradoEm": datetime.now(FUSO).isoformat(timespec="seconds"),
        "origem": os.path.basename(origem),
        "escopo": {
            "tiposNoEscopo": TIPOS_NO_ESCOPO,
            "registrosNoEscopo": len(registros),
        },
        "conferencia": {
            "propostasContratadas": len(contratados),
            "valorContratado": round(sum(r["valorContratado"] for r in contratados), 2),
            "propostasSelecionadas": len(selecionados),
            "valorSelecionado": round(sum(r["apoio"] for r in selecionados), 2),
            "valorDesembolsado": round(sum(r["valorLiberado"] for r in registros), 2),
        },
        "opcoes": {
            # O seletor segmentado do topo ("cenário") filtra pelo porte.
            "cenarios": ["Consolidado"] + [f[0] for f in FAIXAS],
            "anos": [str(a) for a in anos] + ([ROTULO_SEM_ANO] if sem_ano else []),
            "regioes": sorted({r["regiao"] for r in registros if r["regiao"]}),
            "ufs": sorted({r["uf"] for r in registros if r["uf"]}),
            "tipologias": [t for t in TIPOLOGIAS if any(r["tipologia"] == t for r in registros)],
            "tipologiasPrevistas": TIPOLOGIAS,
            "faixas": [f[0] for f in FAIXAS],
            "execucoes": sorted({r["categoria"] for r in registros}),
            "fontes": sorted({r["fonte"] for r in registros if r["fonte"]}),
            "situacoes": sorted({r["situacao"] for r in registros if r["situacao"]}),
        },
        "componentes": [{"chave": c[0], "rotulo": c[1], "grupo": c[2]} for c in COMPONENTES],
        "faixas": [{"rotulo": f[0], "teto": f[1]} for f in FAIXAS],
        "classificacao": {"porSituacao": situacoes_cl, "semRegistroNaBase": sobras or []},
        "entregas": None,
        "dicionarioAlertas": ALERTAS,
        "qualidade": {
            "registrosComAlerta": sum(1 for r in registros if r["alertas"]),
            "porTipo": contagem,
        },
        "textos": TEXTOS,
    }


def brl(v):
    return ("R$ " + f"{v:,.2f}").replace(",", "@").replace(".", ",").replace("@", ".")


def conferir(meta):
    c = meta["conferencia"]
    print("-" * 72)
    log("info", "Conferência (comparar com a aba 'Dados para Painel'):")
    print(f"           Propostas selecionadas ...... {c['propostasSelecionadas']}")
    print(f"           Valor selecionado (apoio) ... {brl(c['valorSelecionado'])}")
    print(f"           Propostas contratadas ....... {c['propostasContratadas']}")
    print(f"           Valor contratado ............ {brl(c['valorContratado'])}")
    print(f"           Valor desembolsado .......... {brl(c['valorDesembolsado'])}")
    log("info", f"Classificação: {meta['classificacao']['porSituacao']}")
    q = meta["qualidade"]
    if q["registrosComAlerta"]:
        log("aviso", f"{q['registrosComAlerta']} registro(s) com alerta de consistência:")
        for chave, n in sorted(q["porTipo"].items(), key=lambda kv: -kv[1]):
            print(f"           · {n:>3}  {ALERTAS.get(chave, chave)}")


# =============================================================================
#  8. BASE FICTÍCIA (MOCK) — usada só com --mock, nunca em produção
# =============================================================================

def gerar_mock(quantidade=60):
    """ATENÇÃO: dados INVENTADOS, marcados com "mock": true no JSON."""
    random.seed(42)
    ufs = {"SP": "Sudeste", "MG": "Sudeste", "PR": "Sul", "SC": "Sul", "RS": "Sul",
           "MS": "Centro-Oeste", "MT": "Centro-Oeste", "PI": "Nordeste", "SE": "Nordeste"}
    situacoes = ["Contratada"] * 5 + ["Em ação preparatória"] * 4 + ["Cancelada"]
    registros = []
    for i in range(quantidade):
        uf = random.choice(list(ufs))
        situacao = random.choice(situacoes)
        etapa = SITUACAO_PARA_ETAPA[situacao]
        apoio = round(random.uniform(1e6, 2.5e8), 2)
        contr = apoio if etapa == "contratado" else 0.0
        lib = round(contr * random.uniform(0, 1), 2)
        tip = random.choice(TIPOLOGIAS[:4])
        ano = random.choice([2023, 2024, 2025, 2026])
        reg = {
            "id": 1000 + i, "proposta": f"MOCK-{i:04d}", "anoProposta": ano, "tci": None,
            "contrato": None, "tipo": "Avançar Cidades", "programa": "MOCK", "uf": uf,
            "regiao": ufs[uf], "municipio": f"Município {i:02d}", "proponente": f"Prefeitura {i:02d}",
            "tipoProponente": "Município", "agente": random.choice(["CAIXA", "BRDE"]), "fonte": "FIN",
            "empreendimento": f"[MOCK] {tip} — exemplo {i:02d}", "situacao": situacao, "etapa": etapa,
            "execucao": "Em execução" if contr else "Em contratação", "apoio": apoio,
            "contrapartida": round(apoio * 0.05, 2), "valorContratado": contr, "valorLiberado": lib,
"anoPortaria": ano, "rotuloAno": str(ano), "portaria": None,
            "dataAssinatura": None, "processoSei": None, "observacoes": None, "noEscopo": True,
            "faixa": faixa_de(apoio), "km": 0.0, "unidades": 0.0, "entregas": None, "migrado": False,
            "tipologia": tip, "criterioTipologia": "MOCK", "situacaoClassificacao": "MOCK",
            "componentes": random.sample([c[0] for c in COMPONENTES], 2),
        }
        reg["modo"] = tip
        reg["categoria"] = reg["execucao"]
        reg["alertas"] = auditar(reg)
        registros.append(reg)
    return registros


# =============================================================================
#  9. ESCRITA DOS ARQUIVOS
# =============================================================================

def escrever(pacote, caminho_json, caminho_js):
    with open(caminho_json, "w", encoding="utf-8") as f:
        json.dump(pacote, f, ensure_ascii=False, indent=1)
    os.makedirs(os.path.dirname(caminho_js), exist_ok=True)
    compacto = json.dumps(pacote, ensure_ascii=False, separators=(",", ":"))
    with open(caminho_js, "w", encoding="utf-8") as f:
        f.write("/* Gerado por gerar_dados.py — não editar à mão.\n"
                "   Espelha dados.json para permitir abrir o painel por duplo\n"
                "   clique (file://), onde o fetch() é bloqueado pelo navegador. */\n")
        f.write("window.DADOS_PAINEL = " + compacto + ";\n")


def main():
    p = argparse.ArgumentParser(description="Gera a camada de dados do Painel Avançar Cidades.")
    p.add_argument("--planilha", default=PLANILHA_PADRAO)
    p.add_argument("--saida-json", default="dados.json")
    p.add_argument("--saida-js", default="assets/js/dados-embutido.js")
    p.add_argument("--mock", action="store_true", help="gera base fictícia, sem ler a planilha")
    args = p.parse_args()

    agora = datetime.now(FUSO)
    print("=" * 72)
    print(" PAINEL AVANÇAR CIDADES — geração da base de dados")
    print(f" {agora.strftime('%d/%m/%Y %H:%M')}")
    print("=" * 72)

    sobras = []
    if args.mock:
        log("aviso", "Modo MOCK: os dados gerados são fictícios.")
        registros, origem = gerar_mock(), "MOCK"
    else:
        log("info", f"Lendo '{ABA_BASE}' e '{ABA_CLASSIFICACAO}' de {args.planilha}")
        registros, sobras = ler_registros(args.planilha)
        origem = args.planilha
    if not registros:
        raise SystemExit("Nenhum registro do programa encontrado — confira a coluna 'Tipo'.")
    log("ok", f"{len(registros)} registro(s) do programa lido(s).")

    meta = montar_meta(registros, origem, agora.strftime("%d/%m/%Y"), sobras)
    meta["mock"] = bool(args.mock)
    conferir(meta)
    escrever({"meta": meta, "registros": registros}, args.saida_json, args.saida_js)
    print("-" * 72)
    log("ok", f"Gerado: {args.saida_json}")
    log("ok", f"Gerado: {args.saida_js}")
    print("=" * 72)


if __name__ == "__main__":
    main()
