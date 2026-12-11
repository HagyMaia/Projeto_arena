# ArenaGo — Homologação da Autenticação Google OAuth (V4)

## 1. Visão Geral e Arquitetura de Autenticação

A versão V4 do ArenaGo substitui integralmente os antigos mecanismos demonstrativos e simulados por uma integração real, segura e padronizada com o **Google Identity Services (GSI)**.

```mermaid
sequenceDiagram
    autonumber
    actor Player as Jogador
    participant Browser as Frontend (Next.js)
    participant Google as Google Identity Services
    participant API as Backend FastAPI
    participant DB as PostgreSQL (Neon)

    Player->>Browser: Clica em "Continuar com Google"
    Browser->>Google: Inicializa prompt/popup GSI com Client ID
    Google->>Player: Solicita consentimento e escopos (profile, email)
    Player-->>Google: Autoriza acesso
    Google-->>Browser: Retorna Google ID Token (JWT assinado pelo Google)
    Browser->>API: POST /api/v1/auth/google { token: id_token }
    API->>API: Decodifica JWT, valida expiração, extrai sub, email, name, picture
    API->>DB: Busca usuário pelo email
    alt Usuário não existe
        API->>DB: Cria novo usuário com role = "PLAYER", avatar_url = picture
    else Usuário já cadastrado
        API->>DB: Atualiza avatar_url e name caso vazios
    end
    API-->>Browser: Retorna { access_token, token_type: "bearer", user }
    Browser->>Browser: Armazena token e dados na sessão (localStorage)
    Browser->>Player: Redireciona para o destino pretendido (Checkout / Agendamento)
```

---

## 2. Layout Dividido (Split-Screen)

Conforme os requisitos da especificação V4, a página de autenticação (`/login`) foi estruturada com layout responsivo:

### 2.1. Painel Esquerdo (Desktop - `lg:w-1/2`)
- **Fundo Temático:** Imagem desportiva profissional em alta resolução com overlay em degradê esmeralda/marinho (`emerald-950/80` to `gray-950/90`).
- **Brand Slogan:** *"ArenaGo — Conectando pessoas, arenas e esporte."*
- **Apresentação de Modalidades:** Futebol Society, Beach Tennis, Vôlei de Praia, Futevôlei e Padel.
- **Destaques de Confiança:** Mais de 45.000 partidas realizadas, confirmação instantânea via Pix e gestão inteligente em tempo real.

### 2.2. Painel Direito (Formulário Unificado)
- **Logotipo Oficial:** ArenaGo com ícone estilizado em esmeralda.
- **Botão Oficial do Google:** Em conformidade com o guia de marcas do Google Identity:
  - Fundo branco com borda sutil, ícone oficial multi-color do Google (`G`), tipografia de peso médio (`font-medium`) e texto *"Continuar com Google"*.
- **Divisor Semântico:** *"ou continue com seu e-mail"*.
- **Formulário de E-mail/Senha:** Para usuários corporativos e administradores autorizados.
- **Termos e Privacidade:** Links diretos para os Termos de Uso e Política de Privacidade da plataforma.

### 2.3. Adaptação Mobile (`< 1024px`)
- O painel ilustrativo esquerdo é ocultado de forma responsiva (`hidden lg:flex`).
- O usuário mobile visualiza diretamente o formulário centralizado com máxima ergonomia de toque e carregamento imediato.

---

## 3. Diretrizes de Segurança e Proteção de Privilégios

1. **Atribuição Estrita de Papel (`role="PLAYER"`):**
   - O cadastro público via Google OAuth ou e-mail atribui impreterivelmente o papel de `PLAYER`.
   - É terminantemente impossível a um usuário escalar seu próprio privilégio para `MANAGER` ou `SUPERADMIN` via payload de cadastro ou token do Google.
2. **Prevenção de Duplicidade:**
   - A vinculação de conta é feita unicamente pelo endereço de e-mail verificado pelo Google (`email_verified == True`).
3. **Persistência de Dados e Avatar:**
   - A foto retornada pelo Google (`picture`) é persistida na coluna `avatar_url` do PostgreSQL e exibida no cabeçalho global e no menu de perfil do usuário.
4. **Tratamento de Sessão e Redirecionamento:**
   - Quando um jogador não autenticado seleciona horários no agendamento e clica em *"Avançar para Pagamento"*, o fluxo preserva o estado da reserva e o redireciona automaticamente para a tela de pagamento após o login com sucesso.
5. **Remoção de Bypasses:**
   - Todos os botões de login simulado (*"Entrar como Admin"*, *"Entrar como Gestor"*, *"Entrar como Jogador"*) foram sumariamente expurgados do código-fonte.
