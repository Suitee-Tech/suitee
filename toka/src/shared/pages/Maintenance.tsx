// Re-export from decomposed module. The root page is orchestrated in
// ./Maintenance/index.tsx; this file keeps backward-compat for all existing
// imports like `import { Maintenance } from "./Maintenance"`.
export { Maintenance } from "./Maintenance/index";
