// The DS Employee_Database choice lists (lib/domain/dsExtra.js PERSON_FIELDS; docs/DS_COMPARISON.md, section 19.8).
export const PREFIXES = ['Mr.', 'Mrs.', 'Ms.'];
export const WORKER_TYPES = ['Employee - FT Installer', 'Employee - Casual Installer', 'Employee - FT Fabricator', 'Employee - Casual Fabricator', 'Employee - Management', 'Subby - Local Installer', 'Subby - Local Fabricator', 'Subby - Local Wet Hire Contractor', 'Subby - Interstate'];
export const DS_ROLES = ['Project Manager', 'Trade Staff', 'Fab Manager', 'Install Coordinator'];
/** The DS manager checkboxes, shown from the person's roles (an administrator gives roles). */
export const ROLE_FLAGS: [string, string][] = [['project_manager', 'Project Manager'], ['fab_manager', 'Fabrication Manager'], ['second_ic', 'Fabrication 2IC']];
/** DS Workers_Inductions Induction_Name (lib/domain/dsExtra.js INDUCTION_NAMES). */
export const INDUCTION_NAMES = ['Crown', 'FED SQUARE', 'JLL', 'Melbourne Museum', 'OCEANA GLASS', 'Vicinity'];
