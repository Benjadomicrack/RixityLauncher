export type Ad = {
    id: string;
    sponsor: string;
    title: string;
    text: string;
    image?: string; // https://… (opcional)
    url?: string; // https://… (a dónde lleva el clic)
    cta?: string; // texto del botón
    weight?: number; // más peso = sale más seguido
    placement?: ("banner" | "loading")[]; // dónde puede salir (por defecto, en ambos)
};

export const CONFIG = {
    serverName: "RixityMC",
    serverHost: "rixitymc.us", // ej: "play.rixitymc.net" — vacío = sin botón de entrada directa
    discord: "https://discord.gg/xnkJBCDUbr", // https://discord.gg/…
    web: "", // https://…

    // Login premium: Client ID de tu app de Azure (ver instrucciones en el chat)
    azureClientId: "3f10d012-9e42-4e97-8794-9fcecebcc439",

    // Anuncios: URL pública de tu ads.json (GitHub raw, tu web, etc.). Vacío = solo anuncios propios.
    adsUrl: "",
    // Opcional: endpoint tuyo que cuente impresiones/clics (recibe ?ad=ID&e=impression|click&c=ID_INSTALACION)
    trackUrl: "",
};

// Anuncios de la casa: salen cuando no hay ads.json o no hay conexión.
export const HOUSE_ADS: Ad[] = [
    {
        id: "house-server",
        sponsor: "RixityMC",
        title: "Juega en RixityMC",
        text: "El servidor oficial de RixityLauncher. HCF, PvP y mucho más.",
        cta: "Ver servidor",
        weight: 3,
    },
{
    id: "house-ads",
    sponsor: "RixityLauncher",
    title: "¿Quieres anunciarte aquí?",
    text: "Llega a toda la comunidad de RixityMC directamente desde el launcher.",
    cta: "Contactar",
    weight: 1,
    placement: ["banner"],
},
];
