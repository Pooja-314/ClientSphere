'use client';

import { ActivityDetailView } from '@/components/ActivityDetailView';

export default function TaskDetailPage() {
  return <ActivityDetailView backHref="/tasks" backLabel="Tasks" />;
}
