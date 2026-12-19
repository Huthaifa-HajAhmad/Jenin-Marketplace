import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './schema';

export const ownerHoursEntries = sqliteTable('owner_hours_entries', {
  id: text('id').primaryKey(),
  workDate: text('work_date').notNull(),
  category: text('category', {
    enum: [
      'intake_inspection',
      'managed_listing',
      'order_fulfillment',
      'delivery_coordination',
      'disputes_support',
      'settlement_admin',
      'volunteer_dev',
      'other',
    ],
  }).notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  isVolunteerDev: integer('is_volunteer_dev', { mode: 'boolean' }).notNull().default(false),
  expenseAgorot: integer('expense_agorot').notNull().default(0),
  notesAr: text('notes_ar'),
  recordedById: text('recorded_by_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
});
