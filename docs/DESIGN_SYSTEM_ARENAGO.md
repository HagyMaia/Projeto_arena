# ArenaGo — Design System Oficial & Diretrizes Visuais (V4)

## 1. Identidade e Filosofia Visual

O **ArenaGo** estabelece uma identidade visual esportiva, premium, moderna e limpa, desenhada especificamente para plataformas SaaS de alta performance.

> [!IMPORTANT]
> **Diferenciação de Marca:**
> O ArenaGo adota uma paleta proprietária fundamentada no **Verde Esmeralda (`#059669` / `#10B981`)** e **Teal Marinho (`#0D9488`)**, complementada por acentos pontuais em **Coral Vibrante (`#FF7043` / `#F97316`)** exclusivamente para chamadas de ação primárias (CTA) e destaques de horários nobres.
> É expressamente proibida a utilização do tom alaranjado institucional característico do Agendei Quadras.

---

## 2. Paleta de Cores e Tokens de Acessibilidade (WCAG 2.2 AA)

Todos os contrastes do ArenaGo cumprem rigorosamente os padrões **WCAG 2.2 Nível AA** (mínimo de 4.5:1 para texto padrão e 3:1 para componentes visuais e estados de foco).

### 2.1. Escala Cromática Principal

| Token | Hexadecimal | RGB / HSL | Uso Principal |
| :--- | :--- | :--- | :--- |
| `primary-500` | `#10B981` | `rgb(16, 185, 129)` | Destaques de ação, badges ativas, links primários |
| `primary-600` | `#059669` | `rgb(5, 150, 105)` | Botões primários, estados hover, gradientes |
| `primary-700` | `#047857` | `rgb(4, 120, 87)` | Bordas ativas, contraste dark mode |
| `secondary-600` | `#0D9488` | `rgb(13, 148, 136)` | Badges de modalidade, cabeçalhos de tabela |
| `cta-coral` | `#FF7043` | `rgb(255, 112, 67)` | Botões de reserva imediata, CTA principal |
| `cta-coral-dark` | `#E64A19` | `rgb(230, 74, 25)` | Hover e clique de CTA |

### 2.2. Superfícies e Fundos (Dark Mode WCAG Compliant)

| Token | Hexadecimal | Razão de Contraste | Aplicação |
| :--- | :--- | :--- | :--- |
| `bg-dark-base` | `#0B1220` | > 14:1 contra branco | Fundo principal da aplicação |
| `bg-dark-surface` | `#111827` | > 11:1 contra branco | Cartões, modais, painéis laterais |
| `bg-dark-elevated`| `#1F2937` | > 8:1 contra branco | Inputs, dropdowns, cartões em destaque |
| `border-dark-subtle`| `#374151` | > 3.5:1 contra base | Linhas divisórias, contornos de inputs |
| `border-dark-strong`| `#4B5563` | > 4.5:1 contra base | Bordas ativas e estados de foco |

### 2.3. Tipografia e Escala de Contraste

- **Texto Principal (Branco / Quase Branco):** `#F9FAFB` (Contraste 13.8:1 no fundo `#111827`).
- **Texto Secundário / Muted:** `#9CA3AF` / `#D1D5DB` (Contraste mínimo 5.2:1 no fundo `#111827`, superando a exigência de 4.5:1).
- **Texto Muted Escuro:** `#6B7280` restrito exclusivamente a carimbos de data/hora não críticos.

---

## 3. Componentes Padronizados (CSS Semântico)

No arquivo `apps/web/app/globals.css`, foram padronizadas classes utilitárias para garantir coesão em todas as páginas:

### 3.1. `.card-arenago`
```css
.card-arenago {
  @apply bg-white dark:bg-[#111827] border border-gray-200 dark:border-gray-800 rounded-2xl shadow-sm transition-all;
}
```

### 3.2. `.table-header-arenago`
```css
.table-header-arenago {
  @apply bg-gray-50 dark:bg-[#1F2937] text-gray-700 dark:text-gray-200 uppercase text-xs font-bold tracking-wider;
}
```

### 3.3. `.input-arenago`
```css
.input-arenago {
  @apply bg-white dark:bg-[#1F2937] border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-white rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors;
}
```

---

## 4. Estados dos Horários de Agendamento (Time Slot Pills)

Para assegurar acessibilidade universal (daltônicos e usuários com baixa visão), cada slot de horário combina:
1. **Diferenciação Cromática** (verde, cinza, vermelho/âmbar).
2. **Ícone / Símbolo Semântico** (Relógio, Checkmark, Cadeado, Ferramenta).
3. **Texto Explícito de Status** legível por leitores de tela e visualizadores.

| Estado | Cor de Fundo | Cor da Borda | Texto / Preço | Ícone | Ação Permitida |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Disponível** | `bg-white dark:bg-gray-800/80` | `border-gray-300 dark:border-gray-700` | Valor em `text-emerald-500 font-bold` | `Clock` | Seleção do horário |
| **Selecionado** | `bg-emerald-600 text-white` | `border-emerald-500 ring-2 ring-emerald-400` | `R$ Valor • Selecionado` | `CheckCircle` | Desseleção |
| **Ocupado / Reservado** | `bg-gray-100 dark:bg-gray-800/40 opacity-60` | `border-gray-200 dark:border-gray-800` | `Ocupado` com risco no preço | `Lock` | Bloqueado para clique |
| **Em Manutenção** | `bg-amber-50 dark:bg-amber-950/30 opacity-60` | `border-amber-300 dark:border-amber-800` | `Manutenção` | `Wrench` | Bloqueado para clique |

---

## 5. Diretrizes de Responsividade

- **Mobile First (< 640px):**
  - Calendário horizontal em trilha contínua com toque deslizante (touch-scroll).
  - Barra de resumo de agendamento flutuante na parte inferior (sticky bottom sheet) com botão de checkout de altura mínima de 48px (área de toque ergonômica).
  - Split-screen de autenticação oculta o painel ilustrativo esquerdo e exibe o formulário de login centralizado.
- **Tablet (641px - 1024px):**
  - Grid de quadras em 1 ou 2 colunas.
  - Filtros de turno em pílulas horizontais segmentadas.
- **Desktop (> 1024px):**
  - Grid completo de quadras com visualização expandida de horários em linhas.
  - Barra de checkout em rodapé suspenso com backdrop blur e detalhamento monetário instantâneo.
