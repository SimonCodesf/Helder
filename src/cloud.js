import { getDeviceValue, setDeviceValue } from "./storage.js?v=3.1.70";
import { SyncEngine } from "./sync-core.js?v=3.1.70";
export function validateCloudConfig(config) {
  if (!config?.supabaseUrl && !config?.publishableKey) return null;
  let url;
  try {
    url = new URL(config.supabaseUrl);
  } catch {
    throw new Error("Controleer de Supabase-URL in config.json.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new Error(
      "Gebruik de HTTPS-project-URL zonder pad of inloggegevens.",
    );
  const key = String(config.publishableKey ?? "");
  if (key.startsWith("sb_secret_"))
    throw new Error("Gebruik nooit een secret- of service-role-key in de app.");
  if (!key.startsWith("sb_publishable_")) {
    try {
      const p = JSON.parse(
        atob(key.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")),
      );
      if (p.role !== "anon") throw new Error();
    } catch {
      throw new Error(
        "Gebruik alleen een publishable key of de oude anon key. Geen service-role-key.",
      );
    }
  }
  if (
    !Array.isArray(config.providers) ||
    !config.providers.length ||
    config.providers.some((p) => !["email", "google", "github"].includes(p))
  )
    throw new Error("Kies email, google en/of github als loginprovider.");
  return { url: url.origin, key, providers: config.providers };
}
class SupabaseTransport {
  constructor(client, userId) {
    this.client = client;
    this.userId = userId;
  }
  async metadata() {
    const { data, error } = await this.client
      .from("helder_collections")
      .select("revision,updated_at")
      .eq("user_id", this.userId)
      .maybeSingle();
    if (error)
      throw new Error(
        "Cloud lezen mislukt. Controleer de backend en je verbinding.",
      );
    return data;
  }
  async read() {
    const { data, error } = await this.client
      .from("helder_collections")
      .select("revision,payload")
      .eq("user_id", this.userId)
      .maybeSingle();
    if (error)
      throw new Error("Cloud lezen mislukt. Je lokale gegevens blijven staan.");
    return data;
  }
  async push(payload, expected) {
    const { data, error } = await this.client.rpc("helder_push", {
      p_payload: payload,
      p_expected: expected,
    });
    if (error)
      throw new Error(
        "Cloud opslaan mislukt. Controleer de backend, je verbinding en de 8 MB-collectielimiet.",
      );
    return data;
  }
}
export class CloudConnection {
  constructor({ getLocal, applyLocal, canSync, onStatus, isBatterySaver }) {
    Object.assign(this, {
      getLocal,
      applyLocal,
      canSync,
      onStatus,
      isBatterySaver,
    });
    this.phase = "local";
    this.loading = true;
    this.config = null;
    this.identity = null;
    this.engine = null;
    this.timer = null;
  }
  notify(phase, message = "") {
    this.phase = phase;
    this.message = message;
    this.onStatus?.();
  }
  async start() {
    try {
      const callback = new URL(location.href),
        returningFromAuth =
          callback.searchParams.has("code") ||
          callback.searchParams.has("token_hash"),
        tokenHash = callback.searchParams.get("token_hash"),
        type = callback.searchParams.get("type");
      const response = await fetch(new URL("../config.json", import.meta.url), {
        cache: "no-cache",
      });
      if (!response.ok) throw new Error("config.json kon niet geladen worden.");
      this.config = validateCloudConfig(await response.json());
      this.loading = false;
      if (!this.config) {
        this.cleanCallback();
        this.notify(
          returningFromAuth ? "error" : "local",
          returningFromAuth
            ? "Vul eerst de syncconfiguratie in voordat je een e-maillink gebruikt."
            : "",
        );
        return;
      }
      const { createClient } = await import("../vendor/supabase.mjs?v=3.1.70");
      const storage = {
        getItem: (key) => getDeviceValue("oauth:" + key),
        setItem: (key, value) => setDeviceValue("oauth:" + key, value),
        removeItem: (key) => setDeviceValue("oauth:" + key, null),
      };
      this.client = createClient(this.config.url, this.config.key, {
        auth: {
          storage,
          flowType: "pkce",
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        realtime: { params: { eventsPerSecond: 1 } },
      });
      this.client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") this.recovering = true;
        if (event === "SIGNED_OUT") this.recovering = false;
        setTimeout(
          () =>
            this.setSession(session).catch((e) =>
              this.notify("error", e.message),
            ),
          0,
        );
      });
      if (tokenHash) {
        if (!["email", "recovery"].includes(type))
          throw new Error("Deze e-maillink wordt niet ondersteund.");
        const { error } = await this.client.auth.verifyOtp({
          token_hash: tokenHash,
          type,
        });
        if (error)
          throw new Error(
            "De e-maillink is ongeldig of verlopen. Vraag een nieuwe link aan.",
          );
        this.recovering = type === "recovery";
      }
      const { data, error } = await this.client.auth.getSession();
      if (error)
        throw new Error("Aanmelden kon niet worden afgerond. Probeer opnieuw.");
      if (
        returningFromAuth &&
        callback.searchParams.get("auth_recovery") === "1" &&
        data.session
      )
        this.recovering = true;
      this.cleanCallback();
      await this.setSession(data.session);
      if (returningFromAuth && data.session) location.hash = "#/settings";
      this.poll = setInterval(() => {
        if (
          !this.isBatterySaver?.() &&
          document.visibilityState === "visible" &&
          navigator.onLine
        )
          this.sync().catch(() => {});
      }, 60000);
      window.addEventListener("online", () => {
        if (!this.isBatterySaver?.()) this.sync().catch(() => {});
      });
      document.addEventListener("visibilitychange", () => {
        if (
          !this.isBatterySaver?.() &&
          document.visibilityState === "visible" &&
          navigator.onLine
        )
          this.sync().catch(() => {});
      });
    } catch (error) {
      this.loading = false;
      this.cleanCallback();
      this.notify("error", error.message);
    }
  }
  async setSession(session) {
    if (!session) {
      this.engine?.cancel();
      this.identity = null;
      this.engine = null;
      this.notify(this.config ? "signed-out" : "local");
      return;
    }
    const id = session.user.id;
    if (this.identity?.id === id && this.engine && !this.recovering) return;
    this.engine?.cancel();
    this.identity = {
      id,
      label:
        session.user.email ||
        session.user.user_metadata?.user_name ||
        "Je account",
    };
    if (this.recovering) {
      this.engine = null;
      this.notify(
        "recovering",
        "Je bent via de herstellink aangemeld. Kies nu een nieuw wachtwoord.",
      );
      return;
    }
    const engine = new SyncEngine({
      transport: new SupabaseTransport(this.client, id),
      store: { get: getDeviceValue, set: setDeviceValue },
      getLocal: this.getLocal,
      applyLocal: this.applyLocal,
      canSync: this.canSync,
      onStatus: ({ phase, message }) => {
        if (this.engine === engine) this.notify(phase, message);
      },
    });
    this.engine = engine;
    await engine.init(id, this.config.url);
    this.notify(engine.phase, engine.message);
    if (engine.meta?.enabled && engine.phase !== "account-mismatch")
      this.sync().catch(() => {});
  }
  cleanCallback() {
    const url = new URL(location.href);
    let changed = false;
    for (const key of [
      "code",
      "token_hash",
      "type",
      "auth_recovery",
      "error",
      "error_code",
      "error_description",
    ])
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    if (changed)
      history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  authFailure(error) {
    const messages = {
      invalid_credentials: "E-mailadres of wachtwoord klopt niet.",
      email_not_confirmed: "Bevestig eerst je e-mailadres via de mail.",
      email_address_not_authorized:
        "De maildienst accepteert dit adres niet. Voor andere gebruikers moet de projecteigenaar eigen SMTP instellen.",
      over_email_send_rate_limit:
        "De mailgrens is bereikt. Wacht even; controleer ook de SMTP-instellingen.",
      over_request_rate_limit:
        "Te veel pogingen. Wacht even en probeer opnieuw.",
      weak_password:
        "Je wachtwoord voldoet niet aan de beveiligingsregels van dit project.",
      signup_disabled: "Registratie is in dit project niet toegestaan.",
      captcha_failed:
        "Dit project vereist een aanvullende browsercontrole. Die moet eerst in de aanmeldinterface worden gekoppeld.",
    };
    if (
      error?.status === 0 ||
      /failed to fetch|load failed|networkerror/i.test(error?.message ?? "")
    )
      return new Error(
        `Kan Supabase niet bereiken (${error?.message || "netwerkfout"}). Probeer een harde refresh of wacht even tot DNS herstelt.`,
      );
    const detail = [
      error?.code,
      error?.status != null ? `HTTP ${error.status}` : "",
      !error?.code && error?.message ? error.message.slice(0, 120) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return new Error(
      messages[error?.code] ||
        `Aanmelden of mail versturen mislukt. Controleer de verbinding en de Auth/SMTP-instellingen van het project.${detail ? ` (${detail})` : ""}`,
    );
  }
  async emailAuth(mode, email, password) {
    if (!this.config?.providers.includes("email") || !this.client)
      throw new Error("E-mailaanmelding is niet ingesteld.");
    const base = ["register", "forgot"].includes(mode)
      ? new URL(location.pathname, location.origin).href
      : null;
    let result;
    if (mode === "login")
      result = await this.client.auth.signInWithPassword({ email, password });
    else if (mode === "register")
      result = await this.client.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: base },
      });
    else if (mode === "forgot")
      result = await this.client.auth.resetPasswordForEmail(email, {
        redirectTo: base + "?auth_recovery=1",
      });
    else if (mode === "update") {
      if (!this.identity || !this.recovering)
        throw new Error("Gebruik eerst een geldige herstellink.");
      result = await this.client.auth.updateUser({ password });
    } else throw new Error("Onbekende aanmeldstap.");
    if (result.error) throw this.authFailure(result.error);
    if (mode === "update") {
      this.recovering = false;
      const { data, error } = await this.client.auth.getSession();
      if (error || !data.session)
        throw new Error("Het wachtwoord is gewijzigd. Meld je opnieuw aan.");
      await this.setSession(data.session);
    } else if (result.data?.session) await this.setSession(result.data.session);
    return { session: !!result.data?.session };
  }
  async signIn(provider) {
    if (!this.config?.providers.includes(provider))
      throw new Error("Deze loginprovider is niet ingesteld.");
    if (provider === "email") throw new Error("Gebruik het e-mailformulier.");
    const redirect = new URL(location.pathname, location.origin).href;
    const { error } = await this.client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: redirect },
    });
    if (error)
      throw new Error(
        "Aanmelden kon niet gestart worden. Controleer de providerconfiguratie.",
      );
  }
  async connect() {
    if (!this.engine) throw new Error("Meld je eerst aan.");
    return this.engine.connect();
  }
  markDirty() {
    if (!this.engine?.meta?.enabled) return;
    if (this.engine.phase === "account-mismatch") return;
    this.notify("pending");
    clearTimeout(this.timer);
    if (this.isBatterySaver?.()) return;
    this.timer = setTimeout(() => this.sync().catch(() => {}), 30000);
  }
  async sync() {
    if (!navigator.onLine) {
      if (this.engine?.meta?.enabled)
        this.notify("offline", "Je wijzigingen wachten lokaal op verbinding.");
      return;
    }
    return this.engine?.sync();
  }
  async resolve(choices) {
    return this.engine?.resolve(choices);
  }
  async signOut() {
    clearTimeout(this.timer);
    this.engine?.cancel();
    await setDeviceValue("sync-meta", null);
    await setDeviceValue("sync-recovery", null);
    const { error } = await this.client.auth.signOut({ scope: "local" });
    if (error)
      throw new Error(
        "Afmelden niet afgerond. Probeer opnieuw zodra je online bent.",
      );
    this.identity = null;
    this.engine = null;
    this.notify("signed-out");
  }
}
