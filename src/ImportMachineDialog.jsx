/* SPDX-License-Identifier: LGPL-2.1-or-later */

import React, { useRef, useState } from 'react';
import {
    Alert,
    Button,
    Form,
    FormGroup,
    FormHelperText,
    HelperText,
    HelperTextItem,
    Modal,
    ModalBody,
    ModalFooter,
    ModalHeader,
    Progress,
    Spinner,
    TextInput,
} from '@patternfly/react-core';

import cockpit from 'cockpit';
import { spawnMachinectl, formatBytes } from './utils.js';

const { gettext: _, format } = cockpit;

// Stream a browser File to a server path via cockpit.spawn + stdin.
// Sends 512 KB chunks. Works on all Cockpit versions.
async function streamUpload(file, serverPath, onProgress) {
    const CHUNK = 512 * 1024;
    // umask 077 so the uploaded archive (a full container filesystem —
    // secrets, customer data) isn't briefly world-readable in /var/tmp
    // before it's imported and cleaned up.
    const proc = cockpit.spawn(
        ['bash', '-c', 'umask 077; cat > "$1"', '_', serverPath],
        { superuser: 'require', binary: true, err: 'message' }
    );
    let offset = 0;
    while (offset < file.size) {
        const end = Math.min(offset + CHUNK, file.size);
        const buf = await file.slice(offset, end).arrayBuffer();
        offset = end;
        proc.input(new Uint8Array(buf), offset < file.size);
        if (onProgress) onProgress(offset, file.size);
    }
    await proc;
}

export function ImportMachineDialog({ onClose, onRefresh, onAddNotification }) {
    const fileInputRef = useRef(null);
    const [file, setFile] = useState(null);
    const [name, setName] = useState('');
    const [phase, setPhase] = useState('idle');   // idle | uploading | importing | done | error
    const [uploadProgress, setUploadProgress] = useState(0);
    const [error, setError] = useState(null);

    const running = phase === 'uploading' || phase === 'importing';
    const canSubmit = !running && file !== null && name.trim() !== '';

    const handleImport = async () => {
        setError(null);
        const trimmedName = name.trim();
        const extMatch = file.name.match(/\.(tar\.(gz|xz|bz2|zst)|tgz|txz|tbz2|tzst|tar)$/i);
        const ext = extMatch ? extMatch[0] : '.tar';
        const tmpPath = `/var/tmp/cockpit-nspawn-import-${Date.now()}${ext}`;
        const cleanup = () => cockpit.spawn(['rm', '-f', tmpPath], { superuser: 'require' }).catch(() => {});

        try {
            setPhase('uploading');
            setUploadProgress(0);
            await streamUpload(file, tmpPath, (sent, total) => {
                setUploadProgress(Math.round(sent / total * 100));
            });

            setPhase('importing');
            await spawnMachinectl(['import-tar', tmpPath, trimmedName]);
            await cleanup();

            onRefresh();
            onAddNotification({ type: 'success', title: format(_("Container $0 imported"), trimmedName) });
            setPhase('done');
        } catch (ex) {
            await cleanup();
            setError(ex.message || _("Import failed"));
            setPhase('error');
        }
    };

    return (
        <Modal isOpen onClose={running ? undefined : onClose} variant="small">
            <ModalHeader title={_("Import container")} />
            <ModalBody>
                <Form>
                    {phase !== 'done' && (
                        <>
                            <FormGroup label={_("Container archive")} fieldId="import-file" isRequired>
                                {/* The native <input type="file"> renders its button
                                    label and "No file selected" text in the browser's
                                    own UI language, not the page's — invisible to our
                                    _() translations. Keep it hidden and drive it from
                                    a normal, translatable button + label instead. */}
                                <input
                                    ref={fileInputRef}
                                    id="import-file"
                                    type="file"
                                    accept=".tar,.tar.gz,.tgz,.tar.xz,.txz,.tar.bz2,.tbz2,.tar.zst,.tzst"
                                    disabled={running}
                                    style={{ display: 'none' }}
                                    onChange={(e) => {
                                        const f = e.target.files[0];
                                        if (!f) return;
                                        setFile(f);
                                        if (!name)
                                            setName(f.name.replace(/\.(tar\.(gz|xz|bz2|zst)|tgz|txz|tbz2|tzst|tar)$/, ''));
                                    }}
                                />
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <Button
                                        variant="control"
                                        isDisabled={running}
                                        onClick={() => fileInputRef.current?.click()}
                                    >
                                        {_("Browse…")}
                                    </Button>
                                    <span style={{ color: file ? undefined : '#6a6e73' }}>
                                        {file ? file.name : _("No file selected.")}
                                    </span>
                                </div>
                                <FormHelperText>
                                    <HelperText><HelperTextItem>
                                        {_("Select a container archive (.tar, .tar.gz, .tar.xz, .tar.bz2, or .tar.zst) exported from machinectl or cockpit-nspawn.")}
                                    </HelperTextItem></HelperText>
                                </FormHelperText>
                            </FormGroup>
                            <FormGroup label={_("Container name")} fieldId="import-name" isRequired>
                                <TextInput
                                    id="import-name" value={name}
                                    onChange={(_e, v) => setName(v)}
                                    placeholder={_("my-container")}
                                    isDisabled={running}
                                />
                            </FormGroup>
                        </>
                    )}

                    {phase === 'uploading' && (
                        <Progress
                            value={uploadProgress}
                            title={format(_("Uploading… $0 of $1"),
                                formatBytes(Math.round(uploadProgress / 100 * file.size)),
                                formatBytes(file.size))}
                        />
                    )}

                    {phase === 'importing' && (
                        <p>
                            <Spinner size="sm" style={{ marginRight: '0.5rem' }} />
                            {_("Importing container…")}
                        </p>
                    )}

                    {phase === 'done' && (
                        <Alert variant="success" isInline title={_("Container imported!")}>
                            {format(_("$0 has been imported."), name.trim())}
                        </Alert>
                    )}

                    {phase === 'error' && (
                        <Alert variant="danger" isInline title={_("Import failed")} style={{ marginTop: '1rem' }}>
                            <pre style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: '0.8rem' }}>{error}</pre>
                        </Alert>
                    )}
                </Form>
            </ModalBody>
            <ModalFooter>
                {phase === 'done' ? (
                    <Button variant="primary" onClick={onClose}>
                        {_("Close")}
                    </Button>
                ) : (
                    <>
                        <Button
                            variant="primary"
                            onClick={handleImport}
                            isDisabled={!canSubmit}
                        >
                            {running && <Spinner size="sm" style={{ marginRight: '0.5rem' }} />}
                            {phase === 'uploading'
                                ? _("Uploading…")
                                : phase === 'importing'
                                    ? _("Importing…")
                                    : _("Import")}
                        </Button>
                        <Button variant="link" onClick={onClose} isDisabled={running}>
                            {_("Cancel")}
                        </Button>
                    </>
                )}
            </ModalFooter>
        </Modal>
    );
}
