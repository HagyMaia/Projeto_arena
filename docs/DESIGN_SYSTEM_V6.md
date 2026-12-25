# Design System V6

Fonte de verdade: `apps/web/tailwind.config.ts`, `apps/web/app/globals.css` e `apps/web/components/ui.tsx`.

## Cores

| Uso | Token | Valor |
|---|---|---|
| Marca, ícones, gráficos | `emerald-600` | `#059669` |
| Botão principal com texto branco | `emerald-700` | `#047857` |
| Áreas institucionais | `emerald-900` | `#064E3B` |
| Superfície escura | `slate-900` | `#101714` |
| Fundo claro | `slate-50` | `#F5F7F6` |

O botão usa `#047857` porque branco sobre `#059669` tem contraste 3,8:1, abaixo do mínimo AA de 4,5:1. Com `#047857` são 5,5:1.
Vermelho e âmbar só comunicam erro, perigo ou atenção. Nenhuma outra cor de destaque.

## Tipografia e forma

Manrope. Texto mínimo de 12 px. Pesos até 800, só em títulos institucionais. Raio de 12 a 16 px. Sem gradiente decorativo: a exceção é o escurecimento sobre fotos, para o texto continuar legível.

## Componentes

- Classes: `btn-primary`, `btn-secondary`, `btn-ghost`, `btn-danger`, `card`, `field`, `label`, `muted`, `chip`, `chip-active`, `table-base`, `container-page`.
- React: `Badge`, `Notice`, `EmptyState`, `Skeleton`, `Spinner`, `Stat`, `Modal`, `DashboardShell`, `SafeImage`, `Voucher`.

## Regras

1. Toda superfície define claro e escuro.
2. Situação nunca depende só da cor: há texto junto.
3. Gráfico com uma série usa um único tom, valores ao passar o cursor e opção "Ver tabela".
4. Sem dado, mostrar estado vazio. Nunca um número de exemplo.
5. Textos curtos, sem emoji decorativo e sem nomes de tecnologia para o cliente.
6. Tela que recarrega por filtro usa `useLatest` para descartar respostas atrasadas.

## Pendência conhecida

`app/admin/page.tsx` e `components/MinhaArenaSettings.tsx` receberam os tokens, mas continuam como arquivos grandes, com classes próprias. Devem migrar aos componentes comuns aos poucos.

## Fotos de `/sobre`

Em `apps/web/public/sobre`, baixadas do Pexels (licença Pexels, uso comercial sem atribuição obrigatória): [atletas](https://www.pexels.com/photo/people-playing-volleyball-game-6203531/) e [bola](https://www.pexels.com/photo/indoor-volleyball-on-a-court-line-32602955/). Não use `next/image`: `/_next/image` responde 404 na Vercel com `services`. Gere o WebP nos tamanhos usados e sirva com `<img>`.
