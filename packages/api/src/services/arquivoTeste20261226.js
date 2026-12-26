// Snapshot expressly identified by the administrator as tests on 2026-12-26.
// Exact server-owned identifiers only. No payments, booking status or DB rows are changed.
// Customer history, OS/PDF and refund/financial records remain accessible.
export const ARQUIVO_TESTE_RESERVAS = Object.freeze([
  "a4c81d30-cb7f-4b2b-a138-09dca8160101",
  "d10a9c02-4857-435b-ae00-8a9912be2a70",
  "5e02d87d-7939-4e7a-9d4d-be9b8efb8eb3",
  "6f516c01-3e0c-4cab-81f5-7d77e11b6675",
  "802129c3-b905-49d6-8eb8-2925a994a914",
  "13251f6c-807f-4778-8525-0368352590eb",
  "5af30722-8dcb-456e-ae56-0166640d579f",
  "855b074d-42c5-4849-aac1-77078e95f012",
  "f45e2f10-5a0f-4a12-82e4-6ab9ab014bcc",
  "f28877ff-0fda-49f7-8be9-c4342b9e5d9f",
  "28dbd97f-e6a9-48df-b5f6-b3f2031da423",
  "f1651d57-147b-44e8-97d9-6e63b389f871",
  "3f1dd597-70ab-4f89-8a1f-82de29755b87",
  "5f984e5d-6dea-42df-8a4d-ea8144599ca4",
  "11b69274-ccc8-484a-ab0a-ae2cb636585e",
  "cbce6b8b-1afb-4b35-b101-324433902228",
  "52f31b45-8774-421c-8e75-ac3afca1624d",
  "4d7da63d-d48d-4d4e-b66a-2676417eb99a",
  "895bb559-405a-49de-a59f-bee1ac1a0c31",
  "11f60cd0-3857-436b-a807-5921f3009fcd",
  "5341bff6-4ae0-4613-b423-15216968b62f",
  "428fc8bb-e13b-4e5c-a2a8-62d41ddecf28",
  "7cd5cad5-683d-4b0d-ad9f-249a4165f830"
])
export const ARQUIVO_TESTE_CODIGOS = Object.freeze([
  "GJ-2026-000015",
  "GJ-2026-000024",
  "GJ-2026-000025",
  "GJ-2026-000026",
  "GJ-2026-000027",
  "GJ-2026-000028",
  "GJ04DA019647FA4D85",
  "GJ243C18E0C3CE4540",
  "GJCOY8UY",
  "GJF8ESKP",
  "GJFJXHJ7",
  "GJPIUGUT",
  "GJTYY25O",
  "GJZY3H95",
  "HML-SINAL-PUB0004",
  "HML-SINAL-R1PRIV0002",
  "HML-SINAL-R1PRIV0003",
  "HML-SINAL-R1PRIV2026",
  "QA-3b2d4a80-A",
  "QA-3b2d4a80-B",
  "QA-3b2d4a80-T",
  "QA-DEN-0007",
  "TESTE-WA-SINAL-01"
])
export const ARQUIVO_TESTE_PASSEIOS = Object.freeze([
  "37a75c3f-8be6-4d00-8870-ac7bbc61ad03",
  "3cbbaacb-0dd2-47b9-805d-5b50df5082a3",
  "3dae2bd8-4a98-4b02-8be4-d80b185ea369",
  "63968547-e82a-48c9-9640-45d843e00908",
  "8b738ff5-dad8-4d03-9019-a0022ad55dc0",
  "ab7ec1bd-9ee3-4d55-b3e0-aa3026b02c6d",
  "bea72e17-0132-4508-a1b9-61c302a25567",
  "dca927f9-6197-49b4-9e23-b93450d47486"
])
export const ARQUIVO_TESTE_TRANSLADOS = Object.freeze([
  "1759a29f-4450-4f95-bbf4-8f140fc4c435",
  "9888d184-5fff-4ff5-85cb-77904550fd3c",
  "c7c05e22-b1ae-40dc-b08a-4082f2fcb2d9",
  "fa175a21-48d4-49c2-93d9-59241ea21620"
])
const reservas = new Set(ARQUIVO_TESTE_RESERVAS)
export const reservaTesteArquivada = id => reservas.has(id)
export const semReservasTeste = (rows = []) => rows.filter(b => !reservaTesteArquivada(b.id))
export const filtroArquivoTeste = ids => '(' + ids.join(',') + ')'
export function bloquearOperacaoTesteArquivado(req,res,next) {
  if (reservaTesteArquivada(req.params.id)) return res.status(409).json({error:'Reserva de teste arquivada. Consulte o histórico financeiro, sem executar o serviço.'})
  return next()
}
