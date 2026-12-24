import { useMemo } from 'react';
import { FlatList, Text, View } from 'react-native';
import { pickFiles } from '@/features/documents';
import { OFFICE_MIMES, PDF_MIME } from '@/lib/kinds';
import { lastUsed, useLibrary } from '@/store/library';
import { createStyles, font, space } from '@/theme';
import type { Doc, DocKind } from '@/types';
import { DocRow } from './DocRow';
import { Button, Empty } from './ui';

interface Props {
  accepts: DocKind[];
  multiple?: boolean;
  picked: string[];
  onChange: (ids: string[]) => void;
}

/** First step of every tool: a document from the library, or a file from the phone. */
export function DocPicker({ accepts, multiple, picked, onChange }: Props) {
  const s = useStyles();
  const docs = useLibrary((l) => l.docs);
  const shown = useMemo(
    () => docs.filter((d) => accepts.includes(d.kind) && (d.kind !== 'scan' || d.pages.length > 0)).sort((a, b) => lastUsed(b) - lastUsed(a)),
    [docs, accepts],
  );
  const pdf = accepts.includes('pdf');

  const browse = async () => {
    const added = await pickFiles(pdf ? [PDF_MIME] : OFFICE_MIMES, multiple);
    const ids = added.filter((d: Doc) => accepts.includes(d.kind)).map((d) => d.id);
    if (ids.length) onChange(multiple ? [...picked, ...ids.filter((id) => !picked.includes(id))] : ids.slice(0, 1));
  };

  return (
    <FlatList
      data={shown}
      keyExtractor={(d) => d.id}
      contentContainerStyle={s.list}
      ListHeaderComponent={
        <View style={{ gap: 18, marginBottom: 6 }}>
          <Button label={pdf ? 'Choose a PDF from the phone' : 'Choose a file from the phone'} icon="folder-open-outline" tone="quiet" onPress={browse} />
          {shown.length ? <Text style={s.head}>{multiple ? 'Or tap documents in the order you want them' : 'Or pick from your files'}</Text> : null}
        </View>
      }
      renderItem={({ item }) => {
        const at = picked.indexOf(item.id);
        return (
          <DocRow
            doc={item}
            selected={multiple ? at >= 0 : undefined}
            order={at >= 0 ? at + 1 : undefined}
            onPress={() => onChange(multiple ? (at >= 0 ? picked.filter((x) => x !== item.id) : [...picked, item.id]) : [item.id])}
          />
        );
      }}
      ListEmptyComponent={<Empty icon="documents-outline" title="Nothing suitable in your files" body={pdf ? 'Choose a PDF above, or scan something first.' : 'Choose a Word, PowerPoint or Excel file above.'} />}
    />
  );
}

const useStyles = createStyles((c) => ({
  list: { paddingHorizontal: space.lg, paddingTop: 6, paddingBottom: 120, gap: 8 },
  head: { ...font.small, color: c.dim },
}));
