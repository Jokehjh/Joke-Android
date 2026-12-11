import React from 'react';
import FolderWatchGroup from './storage/FolderWatchGroup';
import { option, type SettingsGroupDef, type SettingsOptionDef } from '../kit';

// src/components/modal/settings/pages/StoragePage.tsx
// The 存储与备份 page: only the watch on the imported folders is left. The media cache, the analysis
// models, the per-kind cache details and the config / song-notes backup groups were removed from
// this build at the product owner's request.

const WATCH: SettingsGroupDef = { id: 'localLibraryWatch', titleKey: 'options.localLibraryWatch' };

/** The only row left on this page: watching the imported folders for new files. */
export const OPTIONS: SettingsOptionDef[] = [option(WATCH, 'localLibraryAutoScan', 'options.localLibraryAutoScan')];


const StoragePage: React.FC = () => (
    <>
        <FolderWatchGroup />
    </>
);

export default StoragePage;
