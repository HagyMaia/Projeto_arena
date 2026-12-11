"use client";

import { api } from "./api";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: any) => void;
          prompt: (callback?: (notification: any) => void) => void;
          renderButton: (parent: HTMLElement, options: any) => void;
          disableAutoSelect: () => void;
          cancel: () => void;
        };
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: any) => void;
            error_callback?: (error: any) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
        };
      };
    };
  }
}

/**
 * Obtém o Client ID do Google configurado para o frontend.
 */
export function getGoogleClientId(): string {
  return process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
}

/**
 * Garante que o script oficial do Google Identity Services (GSI) está carregado na página.
 */
export function loadGoogleScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  if (window.google?.accounts?.oauth2 && window.google?.accounts?.id) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const existing = document.getElementById("google-gsi-client");
    if (existing) {
      const interval = setInterval(() => {
        if (window.google?.accounts?.oauth2) {
          clearInterval(interval);
          resolve();
        }
      }, 100);
      setTimeout(() => {
        clearInterval(interval);
        resolve();
      }, 4000);
      return;
    }

    const script = document.createElement("script");
    script.id = "google-gsi-client";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Falha ao carregar Google Identity Services"));
    document.head.appendChild(script);
  });
}

/**
 * Inicializa o Google Identity Services (One Tap + Botão oficial).
 * Detecta a conta ativa do Google no Chrome/navegador sem requerer qualquer digitação.
 */
export async function initGoogleAuth(
  onSuccess: (data: any) => void,
  onError: (errorMsg: string) => void,
  buttonContainer?: HTMLElement | null
) {
  if (typeof window === "undefined") return;

  const clientId = getGoogleClientId();
  if (!clientId) {
    console.warn("[GoogleAuth] NEXT_PUBLIC_GOOGLE_CLIENT_ID não está configurado.");
    return;
  }

  try {
    await loadGoogleScript();
    if (!window.google?.accounts?.id) return;

    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: async (response: any) => {
        if (response?.credential) {
          try {
            const res = await api.googleLogin(response.credential);
            onSuccess(res);
          } catch (err: any) {
            onError(err.message || "Erro ao autenticar com a conta Google selecionada.");
          }
        }
      },
      auto_select: true, // Login automático instantâneo se houver conta única ativa no Chrome
      cancel_on_tap_outside: true,
    });

    // Renderiza o botão oficial do Google se houver container especificado
    if (buttonContainer && window.google.accounts.id.renderButton) {
      buttonContainer.innerHTML = "";
      window.google.accounts.id.renderButton(buttonContainer, {
        theme: "outline",
        size: "large",
        type: "standard",
        text: "continue_with",
        shape: "rectangular",
        logo_alignment: "left",
        width: buttonContainer.clientWidth ? Math.max(buttonContainer.clientWidth, 240) : 320,
        locale: "pt-BR",
      });
    }

    // Dispara o Google One Tap ("Continuar como [Nome]")
    window.google.accounts.id.prompt((notification: any) => {
      if (notification?.isNotDisplayed?.()) {
        console.log("[Google One Tap] Info:", notification.getNotDisplayedReason?.());
      }
    });
  } catch (err) {
    console.error("[GoogleAuth] Erro ao inicializar GSI:", err);
  }
}

/**
 * Dispara o seletor nativo do Google (Chrome Account Chooser popup)
 * que conecta DIRETAMENTE à conta Google já conectada no Chrome sem formulários de digitação.
 */
export async function triggerGoogleSignIn(
  onSuccess: (data: any) => void,
  onError: (errorMsg: string) => void,
  onLoading?: (isLoading: boolean) => void
) {
  const clientId = getGoogleClientId();
  if (!clientId) {
    onError(
      "Aviso: NEXT_PUBLIC_GOOGLE_CLIENT_ID não está configurado. Configure seu Client ID do Google Cloud Console no arquivo .env.local ou nas variáveis da Vercel para ativar o login direto com o Chrome."
    );
    return;
  }

  try {
    onLoading?.(true);
    await loadGoogleScript();

    if (!window.google?.accounts?.oauth2) {
      onLoading?.(false);
      onError("O serviço Google Identity Services não pôde ser carregado. Verifique sua conexão.");
      return;
    }

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "email profile openid",
      callback: async (tokenResponse: any) => {
        if (tokenResponse?.error) {
          onLoading?.(false);
          if (tokenResponse.error !== "access_denied") {
            onError(`Erro na autenticação Google: ${tokenResponse.error_description || tokenResponse.error}`);
          }
          return;
        }

        if (tokenResponse?.access_token) {
          try {
            // Consulta o perfil oficial da conta ativa selecionada no Google
            const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
              headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
            });
            if (!userInfoRes.ok) {
              throw new Error("Não foi possível carregar os dados de perfil do Google.");
            }
            const profile = await userInfoRes.json();

            // Envia para o backend persistir e gerar sessão JWT oficial
            const loginRes = await api.googleLogin(profile.email, profile.name, profile.picture);
            onLoading?.(false);
            onSuccess(loginRes);
          } catch (err: any) {
            onLoading?.(false);
            onError(err.message || "Falha ao vincular conta Google do navegador.");
          }
        } else {
          onLoading?.(false);
        }
      },
      error_callback: (err: any) => {
        onLoading?.(false);
        console.error("[Google OAuth2] Erro de inicialização:", err);
        onError("Não foi possível abrir o seletor de contas do Google.");
      },
    });

    // prompt: '' aproveita a sessão ativa do Chrome sem forçar nova digitação
    tokenClient.requestAccessToken({ prompt: "" });
  } catch (err: any) {
    onLoading?.(false);
    console.error("[Google OAuth2] Exceção:", err);
    onError(err.message || "Falha ao iniciar conexão com o Google.");
  }
}
