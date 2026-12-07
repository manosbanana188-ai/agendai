// Textos legais (v1.3.0/P0-6). A versão vigente dos Termos de uso e do
// Aviso de privacidade. Ao mudar o texto de forma relevante, troque a
// versão: todo dono de estabelecimento vê a tela de aceite de novo no
// próximo acesso ao painel.
export const TERMS_VERSION = '2026-12-06';
// Identificação de quem opera a plataforma, exibida nos textos legais.
// Vem do .env (LEGAL_NAME, LEGAL_DOC, LEGAL_EMAIL, LEGAL_ADDRESS). Enquanto
// não for preenchida, os textos mostram o campo como pendente.
export const legalInfo = (env) => ({
  name: env.LEGAL_NAME || '', doc: env.LEGAL_DOC || '', email: env.LEGAL_EMAIL || '', address: env.LEGAL_ADDRESS || '',
  termsVersion: TERMS_VERSION,
});
