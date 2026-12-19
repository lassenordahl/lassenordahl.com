// Snow types: plain data. Copy one, change numbers, pass it from snowTypeAt.
// Units follow RESEARCH.md section 2.9 (the papers' own units), not SI:
//   H     N/mm^3   hardness, F_n = H * displaced volume (Mössner 2013). null = no measured firm law
//   S     N/mm^2   shear (cutting) strength of the ledge under the edge. null = ledge never shears
//   k     kN/m^(n+2), n   Bekker pressure-sinkage p = k z^n for the soft layer (p in kPa for z in m)
//   depth m        thickness of the soft layer over the firm base (0 on a piste)
//   rho0, rhoF  kg/m^3   density of the soft layer, and the density it compacts to
//   mu0, muV    glide friction and its rise with speed: mu = mu0 + muV * max(0, v - 5) / 15
//   muS         breakaway (static) glide friction, used below 0.3 m/s
//   muT         friction of the base sliding sideways
//   cD          drag coefficient for a body ploughing through the soft layer (bodyInSnow)
//   temperature C, carried for the caller; no law reads it yet
//   laws        optional { normal, soft, momentum, edge, glide, plough } overrides for this type

export const SNOW = {
  ice: {
    name: "ice", H: 0.21, S: 0.52, mu0: 0.03, muV: 0, muT: 0.2, muS: 0.1,
    k: null, n: null, rho0: 600, rhoF: 917, depth: 0, cD: 2, temperature: -8,
  },
  hardpack: {
    name: "hardpack", H: 0.15, S: 0.25, mu0: 0.04, muV: 0.01, muT: 0.2, muS: 0.1,
    k: null, n: null, rho0: 550, rhoF: 917, depth: 0, cD: 2, temperature: -5,
  },
  softGroomer: {
    name: "soft groomer", H: 0.04, S: 0.08, mu0: 0.05, muV: 0.01, muT: 0.2, muS: 0.1,
    k: null, n: null, rho0: 450, rhoF: 917, depth: 0, cD: 2, temperature: -3,
  },
  slush: {
    name: "spring slush", H: 0.022, S: 0.094, mu0: 0.09, muV: 0.03, muT: 0.2, muS: 0.15,
    k: 400, n: 1.2, rho0: 500, rhoF: 600, depth: 0.08, cD: 2, temperature: 0,
  },
  crud: {
    name: "crud", H: null, S: null, mu0: 0.06, muV: 0.01, muT: 0.2, muS: 0.1,
    k: 100, n: 1.6, rho0: 250, rhoF: 500, depth: 0.3, cD: 2, temperature: -4,
  },
  powder: {
    name: "powder", H: null, S: null, mu0: 0.06, muV: 0.02, muT: 0.2, muS: 0.1,
    k: 30, n: 1.6, rho0: 100, rhoF: 500, depth: 0.5, cD: 2, temperature: -8,
  },
};

export const SNOW_KEYS = ["ice", "hardpack", "softGroomer", "slush", "crud", "powder"];

/** A copy of a preset with some numbers changed: snowType("hardpack", { S: 0.2 }). */
export function snowType(base, changes) {
  const from = typeof base === "string" ? SNOW[base] : base;
  if (!from) throw new Error(`unknown snow type ${base}`);
  return { ...from, ...changes };
}
