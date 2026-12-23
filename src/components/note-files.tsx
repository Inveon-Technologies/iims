"use client";

import { useState } from "react";
import { FileUpload } from "./file-upload";
import { SelectField } from "./ui";

/** Shares files as notes, each under the topic that is chosen when it is sent. */
export function NoteFiles({ action, topics }: { action: string; topics: { id: string; name: string }[] }) {
  const [topicId, setTopicId] = useState("");
  return (
    <div className="space-y-4">
      <SelectField label="Topic of the files" name="topicId" value={topicId} onChange={(event) => setTopicId(event.target.value)}>
        <option value="">Whole batch</option>
        {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
      </SelectField>
      <FileUpload action={action} label="Files to share" extra={topicId ? { topicId } : {}} hint="Photos or PDF files up to 5 MB each. The name of the file becomes the title." />
    </div>
  );
}
