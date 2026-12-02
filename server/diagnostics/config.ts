export function diagnosticsConfig(env=process.env){
  const productionPilot=env.NODE_ENV==='production'&&env.DEMO_MODE!=='true';
  const enabled=env.DIAGNOSTICS_ENABLED===undefined?productionPilot:env.DIAGNOSTICS_ENABLED==='true';
  const pilot=enabled&&(env.DIAGNOSTICS_PILOT_ENABLED===undefined?productionPilot:env.DIAGNOSTICS_PILOT_ENABLED==='true');
  return {enabled,pilot};
}
