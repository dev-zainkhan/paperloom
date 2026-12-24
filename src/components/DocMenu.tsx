import { useState } from 'react';
import { confirmDelete, openDocElsewhere, saveDoc, shareDoc } from '@/features/documents';
import { useDoc, useLibrary } from '@/store/library';
import { useTheme } from '@/theme';
import { Prompt, Row, Sheet } from './ui';

/** Everything you can do with a document as a whole. */
export function DocMenu({ id, onClose, onDeleted }: { id: string | null; onClose: () => void; onDeleted?: () => void }) {
  const doc = useDoc(id ?? undefined);
  const update = useLibrary((l) => l.update);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const { c } = useTheme();
  const then = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <>
      <Sheet open={!!doc} onClose={onClose} title={doc?.title}>
        {doc ? (
          <>
            <Row icon="share-social-outline" title="Share" detail={doc.kind === 'scan' ? 'Sent as a PDF' : undefined} onPress={then(() => shareDoc(doc))} />
            <Row icon="download-outline" title="Save to phone" onPress={then(() => saveDoc(doc))} />
            <Row icon="open-outline" title="Open in another app" onPress={then(() => openDocElsewhere(doc))} />
            <Row icon="create-outline" title="Rename" onPress={then(() => setRenaming({ id: doc.id, title: doc.title }))} />
            <Row
              icon={doc.starred ? 'star' : 'star-outline'}
              iconColor={doc.starred ? c.sun : undefined}
              title={doc.starred ? 'Remove star' : 'Star'}
              onPress={then(() => update(doc.id, { starred: !doc.starred }))}
            />
            <Row icon="trash-outline" title="Delete" danger onPress={then(() => confirmDelete([doc], onDeleted))} />
          </>
        ) : null}
      </Sheet>
      <Prompt
        open={!!renaming}
        title="Rename"
        initial={renaming?.title}
        action="Save"
        onClose={() => setRenaming(null)}
        onSubmit={(title) => renaming && update(renaming.id, { title })}
      />
    </>
  );
}
