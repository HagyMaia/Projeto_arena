/**
 * E2E das jornadas críticas. Requer API local (8001) com banco descartável e o frontend em BASE_URL.
 * Nunca execute contra produção: o roteiro cria e altera dados.
 * O Mercado Pago é simulado no navegador; as demais chamadas usam a API e o banco reais do ambiente local.
 */
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3200";
if (!/127\.0\.0\.1|localhost/.test(BASE)) throw new Error("E2E permitido apenas em ambiente local.");
const browser = await chromium.launch();
const results = [];
const uid = Date.now().toString().slice(-8);
let ip = 0;

async function journey(name, fn, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, locale: "pt-BR", timezoneId: "America/Manaus", extraHTTPHeaders: { "x-real-ip": `10.${uid.slice(0, 2)}.${uid.slice(2, 4)}.${++ip}` } }); // um IP por jornada: o limite de tentativas segue ativo
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  try {
    await fn(page, context);
    assert.deepEqual(errors, [], "erros de JavaScript na página");
    results.push([true, name]);
  } catch (e) {
    results.push([false, name, String(e.message).slice(0, 600)]);
    await page.screenshot({ path: `${process.env.OUT || "."}/falha-${results.length}.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}
const login = async (page, email, password, redirect = "") => {
  await page.goto(`${BASE}/login${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ""}`);
  await page.getByLabel("E-mail").fill(email);
  await page.locator("#senha").fill(password);
  await page.getByRole("button", { name: /^(Entrar|Acessar o painel)$/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
};
const manager = (page) => login(page, "gestor@beacharena.com.br", "arena123");
const nextWeek = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

await Promise.all([
  journey("Telefone e WhatsApp persistem após recarregar, novo login e na página pública", async (page, context) => {
    const phone = `(92) 3${uid.slice(0, 3)}-${uid.slice(3, 7)}`;
    const wa = `(92) 9${uid.slice(0, 4)}-${uid.slice(4)}`;
    await manager(page);
    await page.goto(`${BASE}/manager?tab=arena`);
    const phoneInput = page.locator('input:near(:text("Telefone de Contato"))').first();
    await page.locator("#arena-whatsapp").waitFor();
    await phoneInput.fill(phone);
    await page.locator("#arena-whatsapp").fill(wa);
    await page.getByRole("button", { name: "Salvar Alterações" }).click();
    await page.getByText("atualizados com sucesso").waitFor();
    for (const relogin of [false, true]) {
      if (relogin) {
        await page.evaluate(() => localStorage.clear());
        await manager(page);
      }
      await page.goto(`${BASE}/manager?tab=arena`);
      await page.locator("#arena-whatsapp").waitFor();
      assert.equal(await phoneInput.inputValue(), phone);
      assert.equal(await page.locator("#arena-whatsapp").inputValue(), wa);
    }
    await page.goto(`${BASE}/schedule?venue=beach-arena-itaim`);
    const href = await page.getByRole("link", { name: "Falar com a arena" }).getAttribute("href");
    assert.ok(href.includes(wa.replace(/\D/g, "")), href);
    const others = await (await context.request.get(`${BASE}/api/v1/venues/arena-show`)).json();
    assert.notEqual(others.phone, phone);
  }),

  journey("Atleta seleciona horários, entra e recebe o voucher após a confirmação", async (page) => {
    let confirmed = false;
    let sent;
    let intents = 0;
    await page.route("**/payments/venues/*/options", (r) => r.fulfill({ json: { pix: true, card: false, public_key: null } }));
    await page.route("**/payments/create-intent", async (r) => {
      intents++;
      sent = r.request().postDataJSON();
      await r.fulfill({ status: 201, json: { booking_id: "abcdef12-0000-4000-8000-000000000000", payment_id: "p", amount: 120, status: "PENDING", payment_method: "PIX", pix_code: "00020126PIXTESTE", expires_at: new Date(Date.now() + 6e5).toISOString(), venue_name: "", court_name: "", date_formatted: "", time_range: "" } });
    });
    await page.route("**/payments/status/*", (r) => r.fulfill({ json: { booking_id: "x", booking_status: confirmed ? "CONFIRMED" : "PENDING", payment_status: confirmed ? "PAID" : "PENDING", is_confirmed: confirmed, amount: 120 } }));
    await page.goto(`${BASE}/`);
    await page.getByRole("link", { name: /ARENA SHOW/ }).click();
    await page.waitForURL(/schedule/);
    await page.getByLabel("Escolher outra data").fill(nextWeek(8));
    const slot = (t) => page.getByRole("button", { name: new RegExp(`^${t}`) }).nth(1);
    await slot("10:00").click();
    await slot("14:00").click(); // não é contíguo: substitui a seleção
    await page.getByText("1 hora", { exact: true }).waitFor();
    await slot("15:00").click();
    await page.getByText("2 horas", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByRole("link", { name: "Entrar ou criar conta" }).click();
    await page.getByLabel("E-mail").fill("jogador@arenago.com.br");
    await page.locator("#senha").fill("player123");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.waitForURL(/checkout/);
    const pay = page.getByRole("button", { name: /^Pagar.* com Pix/ });
    await page.getByText("Confirme que leu").waitFor();
    assert.ok(await pay.isDisabled(), "pagamento liberado sem aceitar as regras");
    await page.getByRole("button", { name: "Ver regras de cancelamento" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Fechar" }).click();
    await page.getByLabel("Observação para a arena").fill("Levar coletes");
    await page.getByRole("checkbox").check();
    await pay.evaluate((b) => { b.click(); b.click(); }); // toque duplo
    await page.getByText("Pague em até").waitFor();
    assert.equal(await page.getByText("Código da reserva").count(), 0, "voucher antes da confirmação");
    assert.equal(intents, 1, "cobrança duplicada");
    assert.equal(sent.notes, "Levar coletes");
    assert.ok(sent.start_time.includes("T14:00") && sent.end_time.includes("T16:00"), JSON.stringify(sent));
    confirmed = true;
    await page.getByText("Reserva confirmada").waitFor();
    await page.getByText("AG-ABCDEF12").waitFor();
  }, { width: 375, height: 812 }),

  journey("Checkout sem Mercado Pago conectado não simula pagamento", async (page) => {
    await page.goto(`${BASE}/schedule?venue=arena-edgol&date=${nextWeek(3)}`);
    await page.getByRole("button", { name: /^11:00/ }).first().click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByText("Pagamento online indisponível").waitFor();
  }),

  journey("Balcão, pagamento, série semanal, bloqueio e cancelamento na agenda", async (page) => {
    const day = nextWeek(20 + (Number(uid) % 300));
    await manager(page);
    await page.goto(`${BASE}/manager?tab=agenda`);
    await page.getByLabel("Data", { exact: true }).fill(day);
    const cell = (h) => page.locator("tr", { has: page.getByRole("rowheader", { name: h }) }).getByRole("button").nth(1);
    await cell("10:00").click();
    await page.getByLabel("Cliente ou turma").fill(`Balcão ${uid}`);
    await page.getByRole("button", { name: "Criar reserva" }).click();
    await page.getByText("Reserva de balcão criada").waitFor();
    await cell("10:00").getByText("A pagar").waitFor();
    await cell("10:00").click();
    await page.getByRole("button", { name: "Registrar pagamento" }).click();
    await cell("10:00").getByText("Pago", { exact: true }).waitFor();
    await cell("12:00").click();
    await page.getByRole("button", { name: "Bloquear", exact: true }).click();
    await page.getByRole("button", { name: "Bloquear horário" }).click();
    await page.getByText("Horário bloqueado").waitFor();
    await cell("12:00").and(page.locator('[title^="12:00"]:not([title$="Livre"])')).waitFor();
    await cell("12:00").click();
    await page.getByText("Horário liberado").waitFor();
    await cell("15:00").click();
    await page.getByRole("button", { name: "Semanal" }).click();
    await page.getByLabel("Cliente ou turma").fill(`Turma ${uid}`);
    await page.getByRole("button", { name: "Criar série" }).click();
    await page.getByText("4 reservas semanais criadas").waitFor();
    await page.getByRole("button", { name: "Recorrentes" }).click();
    await page.getByLabel("Buscar").fill(`Turma ${uid}`);
    await page.getByRole("button", { name: `Turma ${uid}` }).nth(3).waitFor();
    await page.getByRole("button", { name: `Turma ${uid}` }).first().click();
    await page.getByRole("button", { name: "Cancelar próximas da série" }).click();
    await page.getByText("4 datas canceladas").waitFor();
    await page.getByRole("button", { name: "Clientes" }).click();
    await page.getByRole("cell", { name: `Balcão ${uid}` }).waitFor();
  }),

  journey("Resposta atrasada da agenda não sobrescreve a data escolhida", async (page) => {
    await manager(page);
    let first = true;
    await page.route("**/manager/timeline*", async (r) => {
      if (!first) return r.continue();
      first = false;
      const response = await r.fetch();
      const json = await response.json();
      json.timeline[0].courts[0].slots[0] = { ...json.timeline[0].courts[0].slots[0], status: "BLOCKED", reason: "RESPOSTA ANTIGA" };
      await new Promise((ok) => setTimeout(ok, 2500));
      await r.fulfill({ json }).catch(() => {});
    });
    await page.goto(`${BASE}/manager?tab=agenda`);
    await page.getByLabel("Data", { exact: true }).fill(nextWeek(15));
    await page.getByRole("rowheader", { name: "10:00" }).waitFor();
    await page.waitForTimeout(3000);
    assert.equal(await page.getByText("RESPOSTA ANTIGA").count(), 0);
  }),

  journey("Atleta edita o perfil, troca a senha e cancela uma reserva", async (page, context) => {
    const email = `perfil${uid}@example.com`;
    const post = (path, data, headers) => context.request.post(`${BASE}/api/v1${path}`, { data, headers });
    assert.equal((await post("/auth/register", { email, full_name: "Nome Antigo", password: "Senha-perfil-1" })).status(), 201);
    await login(page, email, "Senha-perfil-1");
    await page.goto(`${BASE}/player`);
    await page.getByRole("tab", { name: "Meus dados" }).click();
    await page.getByLabel("Nome completo").fill("Nome Novo");
    await page.getByLabel("Telefone com DDD").fill("(92) 98888-1234");
    await page.getByRole("button", { name: "Salvar dados" }).click();
    await page.getByText("Dados atualizados").waitFor();
    await page.getByLabel("Senha atual").fill("Senha-perfil-1");
    await page.getByLabel(/^Nova senha/).fill("Senha-perfil-2");
    await page.getByRole("button", { name: "Alterar senha" }).click();
    await page.getByText("Senha alterada").waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "Olá, Nome" }).waitFor();
    const token = await page.evaluate(() => localStorage.getItem("arenago_token"));
    const venue = await (await context.request.get(`${BASE}/api/v1/venues/arena-edgol`)).json();
    const day = nextWeek(30 + (Number(uid) % 200));
    const r = await post("/bookings", { court_id: venue.courts[0].id, start_time: `${day}T18:00:00Z`, end_time: `${day}T19:00:00Z` }, { Authorization: `Bearer ${token}` });
    assert.equal(r.status(), 201, await r.text());
    await page.reload();
    await page.getByRole("button", { name: /18:00 às 19:00/ }).click();
    await page.getByRole("button", { name: "Cancelar reserva" }).click();
    await page.getByText("Reserva cancelada.").waitFor();
    await page.getByRole("tab", { name: "Histórico" }).click();
    await page.getByRole("button", { name: /18:00 às 19:00/ }).waitFor();
  }),

  journey("Feriado fecha a arena e é reaberto; funcionário não vê o financeiro", async (page, context) => {
    const day = nextWeek(400 + (Number(uid) % 300));
    await manager(page);
    const token = await page.evaluate(() => localStorage.getItem("arenago_token"));
    await page.goto(`${BASE}/manager?tab=agenda`);
    await page.getByRole("button", { name: "Fechar datas" }).click();
    await page.getByLabel("Primeiro dia").fill(day);
    await page.getByLabel("Motivo").fill(`Feriado ${uid}`);
    await page.getByRole("button", { name: "Fechar arena no período" }).click();
    const row = page.getByRole("listitem").filter({ hasText: `Feriado ${uid}` });
    await row.waitFor();
    const schedule = async () => JSON.stringify(await (await context.request.get(`${BASE}/api/v1/venues/beach-arena-itaim/schedule?target_date=${day}`)).json());
    assert.ok(!(await schedule()).includes('"is_available":true'), "horário livre em dia fechado");
    await row.getByRole("button", { name: "Reabrir" }).click();
    await row.waitFor({ state: "detached" });
    assert.ok((await schedule()).includes('"is_available":true'));
    const email = `func${uid}@example.com`;
    const register = await context.request.post(`${BASE}/api/v1/auth/register`, { data: { email, full_name: "Funcionário E2E", password: "Senha-func-1" } });
    assert.equal(register.status(), 201);
    const r = await context.request.post(`${BASE}/api/v1/manager/venues/current/employees`, { headers: { Authorization: `Bearer ${token}` }, data: { email, full_name: "Funcionário E2E", role: "EMPLOYEE" } });
    assert.ok(r.ok(), await r.text());
    await page.evaluate(() => localStorage.clear());
    await login(page, email, "Senha-func-1");
    await page.goto(`${BASE}/manager?tab=financial`);
    await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: "Agenda" }).waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: "Financeiro" }).count(), 0);
    assert.equal(await page.getByRole("heading", { level: 1, name: "Financeiro" }).count(), 0);
  }),

  journey("Todos os módulos do gestor abrem no celular sem estouro lateral", async (page) => {
    await manager(page);
    for (const tab of ["overview", "agenda", "bookings", "recurring", "customers", "financial", "analytics", "courts", "arena", "team", "integrations", "support"]) {
      await page.goto(`${BASE}/manager?tab=${tab}`);
      await page.waitForLoadState("networkidle");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(over <= 1, `${tab}: ${over}px`);
    }
  }, { width: 320, height: 700 }),

  journey("SuperAdmin navega pelos módulos e atleta não acessa os painéis", async (page) => {
    await login(page, "admin@arenago.com.br", "admin123");
    await page.waitForURL(/admin/);
    for (const m of ["Solicitações", "Preços das quadras", "Planos e assinaturas", "Financeiro", "Auditoria", "Contatos da plataforma", "Arenas e proprietários"]) {
      await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: m }).click();
      await page.getByRole("heading", { level: 1, name: m }).waitFor();
    }
    assert.equal(await page.getByText("Limpar Reservas").count(), 0);
    await page.evaluate(() => localStorage.clear());
    await login(page, "jogador@arenago.com.br", "player123");
    for (const p of ["/manager", "/admin"]) {
      await page.goto(BASE + p);
      await page.waitForURL((u) => u.pathname !== p);
    }
  }),

  journey("Fundador só vale após proposta do SuperAdmin e aceite do gestor; vitrine leva o plano ao cadastro", async (page) => {
    await page.goto(`${BASE}/sobre#planos`);
    for (const p of ["Flex", "Start", "Pro", "Premium", "Fundador"]) await page.getByRole("heading", { level: 3, name: p, exact: true }).waitFor();
    assert.equal(await page.getByRole("heading", { level: 3, name: /Starter|Business|Enterprise/ }).count(), 0);
    await page.getByText(/economia de R\$\s480,00 em 12 meses/).waitFor();
    if (process.env.SHOTS) await page.locator("#planos").screenshot({ path: `${process.env.SHOTS}/vitrine.png` });
    await page.getByRole("link", { name: "Solicitar cadastro no plano Fundador" }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("select")].some((s) => s.value === "FUNDADOR"));

    await login(page, "admin@arenago.com.br", "admin123");
    await page.waitForURL(/admin/);
    await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: "Planos e assinaturas" }).click();
    await page.getByRole("heading", { level: 1, name: "Planos e assinaturas" }).waitFor();
    await page.getByRole("row", { name: /Beach Arena/ }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin.png`, fullPage: true });
    await page.getByRole("navigation", { name: "Módulos" }).getByRole("button", { name: "Arenas e proprietários" }).click();
    await page.locator("div", { has: page.getByRole("heading", { name: "Beach Arena Itaim" }) }).getByTitle("Alterar plano comercial e condições contratuais").last().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox").first().selectOption("FUNDADOR");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/proposta.png` });
    await dialog.getByRole("button", { name: "Enviar proposta" }).click();
    await page.getByText("enviada. A arena segue no plano").waitFor();

    await page.evaluate(() => localStorage.clear());
    await page.setViewportSize({ width: 375, height: 800 });
    await manager(page);
    await page.goto(`${BASE}/manager?tab=integrations`);
    await page.getByRole("tab", { name: "Plano: proposta para aceitar" }).click();
    const hire = page.getByRole("button", { name: "Contratar plano Fundador" });
    await hire.waitFor();
    assert.equal(await hire.isDisabled(), true);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/aceite.png`, fullPage: true });
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1);
    await page.getByLabel(/Li e aceito as condições/).check();
    await hire.click();
    await page.getByText("Seu aceite foi registrado").waitFor();
    await page.getByText("A fidelidade de 12 meses começa no primeiro mês pago.").waitFor();
    const [receipt] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Baixar comprovante do aceite" }).click()]);
    assert.match(await readFile(await receipt.path(), "utf8"), /gestor@beacharena.com.br[\s\S]*fundador-v2/);
    const [data] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exportar dados da arena" }).click()]);
    assert.equal(data.suggestedFilename(), "arenago-dados.zip");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/contratado.png`, fullPage: true });
  }),

  journey("Fatura vencida: link do e-mail pede login, Pix é gerado e a quitação só vem do servidor", async (page) => {
    // Cobrança simulada no navegador, como o Mercado Pago; o servidor é coberto por tests/test_subscription_billing.py
    const invoice = { id: "f1", number: "FAT-E2E", plan_name: "Pro", amount: 199.9, status: "OPEN", period_start: "2027-01-10", period_end: "2027-02-10", due_date: "2027-01-10", overdue: true, paid_at: null, payment_method: null, pix_code: null, pix_qr_code: null, pix_expires_at: null };
    let status = "OPEN";
    await page.route(/\/venues\/current\/invoices\?/, (r) => r.fulfill({ json: { active: true, suspended: status === "OPEN", grace_days: 7, due_day: 10, recurring: { available: false, status: null }, invoices: [{ ...invoice, status, overdue: status === "OPEN" }], commission: { online: 0, counter: 0, charged: false } } }));
    await page.route(/\/invoices\/f1\/pix/, (r) => r.fulfill({ json: { ...invoice, pix_code: "000201PIX", pix_qr_code: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } }));
    await page.route(/\/invoices\/f1\/refresh/, (r) => r.fulfill({ json: { ...invoice, status } }));
    await page.goto(`${BASE}/manager?tab=integrations&fatura=f1`);
    await page.waitForURL(/login/);
    await page.getByLabel("E-mail").fill("gestor@beacharena.com.br");
    await page.locator("#senha").fill("arena123");
    await page.getByRole("button", { name: /^(Entrar|Acessar o painel)$/ }).click();
    await page.getByText("Novas reservas e novos cadastros estão suspensos").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fatura.png`, fullPage: true });
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 1);
    await page.getByRole("button", { name: "Pagar com Pix" }).click();
    await page.getByRole("button", { name: "Já paguei, conferir" }).click();
    await page.getByText("ainda não foi confirmado").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pix.png` });
    status = "PAID";
    await page.getByRole("button", { name: "Já paguei, conferir" }).click();
    await page.getByText("Pagamento da fatura FAT-E2E confirmado.").waitFor();
  }, { width: 375, height: 800 }),

  journey("Cadastro de atleta e de arena, senha errada e redirecionamento externo recusado", async (page) => {
    await page.goto(`${BASE}/login?redirect=//example.com`);
    await page.getByLabel("E-mail").fill("jogador@arenago.com.br");
    await page.locator("#senha").fill("errada");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: /\S/ }).first().waitFor();
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.getByLabel("Nome completo").fill("Atleta E2E");
    await page.getByLabel("E-mail").fill(`e2e${uid}@example.com`);
    await page.locator("#senha").fill("Senha-e2e-123");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await page.waitForURL(/\/player/);
    await page.getByText("Você não tem reservas futuras").waitFor();
    await page.route("**/viacep.com.br/**", (r) => r.fulfill({ json: { logradouro: "Rua Teste", bairro: "Centro", localidade: "Manaus", uf: "AM" } }));
    await page.goto(`${BASE}/cadastrar-arena`);
    for (const [l, v] of [["Nome da arena", `Arena ${uid}`], ["Responsável", "Pessoa Teste"], ["WhatsApp com DDD", "92999990000"], ["E-mail", `arena${uid}@example.com`], ["CEP", "69000-000"], ["Número", "10"]]) await page.getByLabel(l).first().fill(v);
    await page.getByLabel("Número").blur();
    await page.waitForFunction(() => [...document.querySelectorAll("input")].some((i) => i.value === "Rua Teste"));
    await page.getByRole("button", { name: "Futevôlei" }).click();
    await page.getByRole("button", { name: "Enviar para análise" }).click();
    await page.getByText("Cadastro recebido").waitFor();
  }),
]);

await browser.close();
for (const [ok, name, msg] of results) console.log(`${ok ? "PASSOU" : "FALHOU"}  ${name}${msg ? `\n        ${msg}` : ""}`);
process.exit(results.every(([ok]) => ok) ? 0 : 1);
