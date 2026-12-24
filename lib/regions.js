// Region names as each cloud provider writes them, and the country codes that open a UN/LOCODE. Data
// only: lib/ids.js decides what to do with it. Compiled on 24 Dec 2026 from published npm packages
// (aws-cdk-lib 2.279.0, mcp-server-cloud-regions 1.0.4). A region opened later has to be added here,
// and adding one changes VERSION in lib/ids.js.
const list = (s) => new Set(s.trim().split(/\s+/));

/** Provider names people use, brought to one. */
export const PROVIDERS = {
  aws: ["amazon", "amazon web services", "amazon aws"],
  azure: ["microsoft", "microsoft azure", "ms azure"],
  gcp: ["google", "google cloud", "google cloud platform"],
  hetzner: ["hetzner cloud"],
  oci: ["oracle", "oracle cloud", "oracle cloud infrastructure"],
  digitalocean: ["digital ocean"],
};

export const REGIONS = {
  aws: list(`
    af-south-1 ap-east-1 ap-east-2 ap-northeast-1 ap-northeast-2 ap-northeast-3 ap-south-1 ap-south-2
    ap-southeast-1 ap-southeast-2 ap-southeast-3 ap-southeast-4 ap-southeast-5 ap-southeast-6 ap-southeast-7
    ca-central-1 ca-west-1 cn-north-1 cn-northwest-1 eu-central-1 eu-central-2 eu-north-1 eu-south-1 eu-south-2
    eu-west-1 eu-west-2 eu-west-3 eusc-de-east-1 il-central-1 me-central-1 me-south-1 me-west-1 mx-central-1
    sa-east-1 us-east-1 us-east-2 us-gov-east-1 us-gov-west-1 us-west-1 us-west-2`),
  azure: list(`
    australiacentral australiacentral2 australiaeast australiasoutheast austriaeast belgiumcentral brazilsouth
    brazilsoutheast canadacentral canadaeast centralindia centralus chilecentral chinaeast chinaeast2 chinaeast3
    chinanorth chinanorth2 chinanorth3 denmarkeast eastasia eastus eastus2 francecentral francesouth germanynorth
    germanywestcentral indonesiacentral israelcentral italynorth japaneast japanwest jioindiacentral jioindiawest
    koreacentral koreasouth malaysiawest mexicocentral newzealandnorth northcentralus northeurope norwayeast
    norwaywest polandcentral qatarcentral southafricanorth southafricawest southcentralus southeastasia southindia
    spaincentral swedencentral swedensouth switzerlandnorth switzerlandwest taiwannorth uaecentral uaenorth uksouth
    ukwest usdodcentral usdodeast usgovarizona usgoviowa usgovtexas usgovvirginia westcentralus westeurope westindia
    westus westus2 westus3`),
  gcp: list(`
    africa-south1 asia-east1 asia-east2 asia-northeast1 asia-northeast2 asia-northeast3 asia-south1 asia-south2
    asia-southeast1 asia-southeast2 australia-southeast1 australia-southeast2 europe-central2 europe-north1
    europe-north2 europe-southwest1 europe-west1 europe-west10 europe-west12 europe-west2 europe-west3 europe-west4
    europe-west6 europe-west8 europe-west9 me-central1 me-central2 me-west1 northamerica-northeast1
    northamerica-northeast2 northamerica-south1 southamerica-east1 southamerica-west1 us-central1 us-east1 us-east4
    us-east5 us-south1 us-west1 us-west2 us-west3 us-west4`),
  hetzner: list("ash fsn1 hel1 hil nbg1 sin"),
  oci: list(`
    af-johannesburg-1 ap-batam-1 ap-chuncheon-1 ap-dcc-canberra-1 ap-hyderabad-1 ap-melbourne-1 ap-mumbai-1
    ap-osaka-1 ap-seoul-1 ap-singapore-1 ap-singapore-2 ap-sydney-1 ap-tokyo-1 ca-montreal-1 ca-toronto-1
    eu-amsterdam-1 eu-frankfurt-1 eu-frankfurt-2 eu-jovanovac-1 eu-madrid-1 eu-madrid-2 eu-madrid-3 eu-marseille-1
    eu-milan-1 eu-paris-1 eu-stockholm-1 eu-turin-1 eu-zurich-1 il-jerusalem-1 me-abudhabi-1 me-dubai-1 me-jeddah-1
    me-riyadh-1 mx-monterrey-1 mx-queretaro-1 sa-bogota-1 sa-santiago-1 sa-saopaulo-1 sa-valparaiso-1 sa-vinhedo-1
    uk-cardiff-1 uk-gov-cardiff-1 uk-gov-london-1 uk-london-1 us-ashburn-1 us-chicago-1 us-gov-ashburn-1
    us-gov-chicago-1 us-gov-phoenix-1 us-langley-1 us-luke-1 us-phoenix-1 us-sanjose-1`),
  digitalocean: list("ams3 atl1 blr1 fra1 lon1 nyc1 nyc2 nyc3 sfo2 sfo3 sgp1 syd1 tor1"),
};

/** ISO 3166-1, plus the two extra codes UN/LOCODE uses: XK (Kosovo) and XZ (international waters). */
export const COUNTRIES = list(`
  ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc
  cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd
  ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh
  ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw
  mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc
  sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy
  uz va vc ve vg vi vn vu wf ws ye yt za zm zw xk xz`);
