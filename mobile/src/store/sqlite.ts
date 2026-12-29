// The phone's own database files, in a folder its backups leave out: another phone could open no line with them.
import { deleteDatabaseSync, openDatabaseSync } from "expo-sqlite";
import { folder } from "../../modules/filament-transport";
import { noFiles, type Files } from "./disk";

export const files: Files = folder ? { open: (name) => openDatabaseSync(name, {}, folder!), remove: (name) => deleteDatabaseSync(name, folder!) } : noFiles;
