'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { loadVerifiedStaffProfile } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  loadStaffConversationMessages,
  loadStaffConversationDetails,
  type StaffConversationDetails,
  type StaffConversationMessage,
} from '@/lib/data/staff-conversations'
import { canEditOwnMessage } from '@/lib/messaging/can-edit-message'

export type StaffConversationActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

const STAFF_MESSAGING_ROLES = new Set(['owner', 'manager', 'receptionist', 'technician'])
const GROUP_MANAGEMENT_ROLES = new Set(['owner', 'manager'])
const MAX_GROUP_MEMBERS = 20

const messageSchema = z.object({
  conversationId: z.string().uuid(),
  body: z.string().min(1).max(2000),
})

const editMessageSchema = z.object({
  messageId: z.string().uuid(),
  body: z.string().min(1).max(2000),
})

const groupSchema = z.object({
  name: z.string().min(1).max(80),
  memberIds: z.array(z.string().uuid()).min(1).max(MAX_GROUP_MEMBERS),
})

const addMembersSchema = z.object({
  conversationId: z.string().uuid(),
  memberIds: z.array(z.string().uuid()).min(1).max(MAX_GROUP_MEMBERS),
})

async function requireStaffMessenger() {
  const profile = await loadVerifiedStaffProfile()
  if (!profile?.hotel_id || !STAFF_MESSAGING_ROLES.has(profile.role)) return null
  return profile
}

function dmKey(userA: string, userB: string): string {
  return [userA, userB].sort().join(':')
}

function revalidateStaffMessagePaths() {
  revalidatePath('/owner/messages')
  revalidatePath('/manager/messages')
  revalidatePath('/receptionist/messages')
  revalidatePath('/technician/messages')
}

async function assertMember(conversationId: string, profileId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('staff_conversation_members')
    .select('profile_id')
    .eq('conversation_id', conversationId)
    .eq('profile_id', profileId)
    .maybeSingle()
  return Boolean(data)
}

async function assertCanViewConversation(
  conversationId: string,
  profile: { id: string; role: string; hotel_id: string | null },
): Promise<boolean> {
  if (profile.role === 'owner' && profile.hotel_id) {
    const admin = createAdminClient()
    const { data } = await admin
      .from('staff_conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('hotel_id', profile.hotel_id)
      .maybeSingle()
    return Boolean(data)
  }
  return assertMember(conversationId, profile.id)
}

export async function getStaffTeamMessages(
  conversationId: string,
): Promise<StaffConversationActionResult<StaffConversationMessage[]>> {
  const profile = await requireStaffMessenger()
  if (!profile) return { success: false, error: 'Not authorized.' }

  if (!(await assertCanViewConversation(conversationId, profile))) {
    return { success: false, error: 'Conversation not found.' }
  }

  const messages = await loadStaffConversationMessages(conversationId, profile.id)

  const admin = createAdminClient()
  if (await assertMember(conversationId, profile.id)) {
    await admin
      .from('staff_conversation_members')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversation_id', conversationId)
      .eq('profile_id', profile.id)
  }

  return { success: true, data: messages }
}

export async function getStaffTeamConversationDetails(
  conversationId: string,
): Promise<StaffConversationActionResult<StaffConversationDetails>> {
  const profile = await requireStaffMessenger()
  if (!profile) return { success: false, error: 'Not authorized.' }

  const details = await loadStaffConversationDetails(conversationId, profile.id, profile)
  if (!details) return { success: false, error: 'Conversation not found.' }

  return { success: true, data: details }
}

export async function postStaffTeamMessage(input: {
  conversationId: string
  body: string
}): Promise<StaffConversationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = messageSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid message.' }
  }

  const profile = await requireStaffMessenger()
  if (!profile) return { success: false, error: 'Not authorized.' }

  if (!(await assertMember(parsed.data.conversationId, profile.id))) {
    return { success: false, error: 'Conversation not found.' }
  }

  const admin = createAdminClient()
  const now = new Date().toISOString()

  const { error } = await admin.from('staff_conversation_messages').insert({
    conversation_id: parsed.data.conversationId,
    author_id: profile.id,
    body: parsed.data.body.trim(),
  })

  if (error) return { success: false, error: error.message }

  await admin
    .from('staff_conversations')
    .update({ updated_at: now })
    .eq('id', parsed.data.conversationId)

  revalidateStaffMessagePaths()
  return { success: true }
}

export async function editStaffTeamMessage(input: {
  messageId: string
  body: string
}): Promise<StaffConversationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = editMessageSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid message.' }
  }

  const profile = await requireStaffMessenger()
  if (!profile) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: message } = await admin
    .from('staff_conversation_messages')
    .select('id, conversation_id, author_id, created_at')
    .eq('id', parsed.data.messageId)
    .maybeSingle()

  if (!message || message.author_id !== profile.id) {
    return { success: false, error: 'Message not found.' }
  }

  if (!(await assertMember(message.conversation_id, profile.id))) {
    return { success: false, error: 'Conversation not found.' }
  }

  const { data: members } = await admin
    .from('staff_conversation_members')
    .select('profile_id, last_read_at')
    .eq('conversation_id', message.conversation_id)

  const otherReadAts = (members ?? [])
    .filter((m) => m.profile_id !== profile.id)
    .map((m) => m.last_read_at)

  const createdAt = message.created_at ?? new Date().toISOString()
  if (!canEditOwnMessage(createdAt, otherReadAts)) {
    return { success: false, error: 'This message can no longer be edited.' }
  }

  const now = new Date().toISOString()
  const { error } = await admin
    .from('staff_conversation_messages')
    .update({ body: parsed.data.body.trim(), edited_at: now })
    .eq('id', message.id)

  if (error) return { success: false, error: error.message }

  await admin
    .from('staff_conversations')
    .update({ updated_at: now })
    .eq('id', message.conversation_id)

  revalidateStaffMessagePaths()
  return { success: true }
}

export async function startStaffDm(
  otherProfileId: string,
): Promise<StaffConversationActionResult<{ conversationId: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await requireStaffMessenger()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  if (otherProfileId === profile.id) {
    return { success: false, error: 'You cannot message yourself.' }
  }

  const admin = createAdminClient()
  const { data: other } = await admin
    .from('profiles')
    .select('id, hotel_id')
    .eq('id', otherProfileId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!other) return { success: false, error: 'Staff member not found.' }

  const key = dmKey(profile.id, otherProfileId)
  const { data: existing } = await admin
    .from('staff_conversations')
    .select('id')
    .eq('hotel_id', profile.hotel_id)
    .eq('dm_key', key)
    .maybeSingle()

  if (existing) return { success: true, data: { conversationId: existing.id } }

  const { data: created, error } = await admin
    .from('staff_conversations')
    .insert({
      hotel_id: profile.hotel_id!,
      conversation_type: 'dm',
      dm_key: key,
      created_by: profile.id,
    })
    .select('id')
    .single()

  if (error || !created) return { success: false, error: error?.message ?? 'Could not start chat.' }

  const { error: memberError } = await admin.from('staff_conversation_members').insert([
    { conversation_id: created.id, profile_id: profile.id },
    { conversation_id: created.id, profile_id: otherProfileId },
  ])

  if (memberError) {
    await admin.from('staff_conversations').delete().eq('id', created.id)
    return { success: false, error: memberError.message }
  }

  revalidateStaffMessagePaths()
  return { success: true, data: { conversationId: created.id } }
}

export async function createStaffGroupChat(input: {
  name: string
  memberIds: string[]
}): Promise<StaffConversationActionResult<{ conversationId: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = groupSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid group.' }
  }

  const profile = await requireStaffMessenger()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const memberSet = new Set(parsed.data.memberIds)
  memberSet.add(profile.id)

  const admin = createAdminClient()
  const { data: validMembers } = await admin
    .from('profiles')
    .select('id')
    .eq('hotel_id', profile.hotel_id)
    .in('id', [...memberSet])

  if ((validMembers?.length ?? 0) !== memberSet.size) {
    return { success: false, error: 'One or more staff members are invalid.' }
  }

  const { data: created, error } = await admin
    .from('staff_conversations')
    .insert({
      hotel_id: profile.hotel_id!,
      conversation_type: 'group',
      name: parsed.data.name.trim(),
      created_by: profile.id,
    })
    .select('id')
    .single()

  if (error || !created) return { success: false, error: error?.message ?? 'Could not create group.' }

  const rows = [...memberSet].map((id) => ({
    conversation_id: created.id,
    profile_id: id,
  }))

  const { error: memberError } = await admin.from('staff_conversation_members').insert(rows)
  if (memberError) {
    await admin.from('staff_conversations').delete().eq('id', created.id)
    return { success: false, error: memberError.message }
  }

  revalidateStaffMessagePaths()
  return { success: true, data: { conversationId: created.id } }
}

export async function addStaffToGroupChat(input: {
  conversationId: string
  memberIds: string[]
}): Promise<StaffConversationActionResult<{ addedCount: number }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = addMembersSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request.' }
  }

  const profile = await requireStaffMessenger()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }
  if (!GROUP_MANAGEMENT_ROLES.has(profile.role)) {
    return { success: false, error: 'Only owners and managers can add members to group chats.' }
  }

  if (!(await assertMember(parsed.data.conversationId, profile.id))) {
    return { success: false, error: 'Conversation not found.' }
  }

  const admin = createAdminClient()
  const { data: conversation } = await admin
    .from('staff_conversations')
    .select('id, conversation_type, hotel_id')
    .eq('id', parsed.data.conversationId)
    .maybeSingle()

  if (!conversation || conversation.hotel_id !== profile.hotel_id) {
    return { success: false, error: 'Conversation not found.' }
  }
  if (conversation.conversation_type !== 'group') {
    return { success: false, error: 'You can only add members to group chats.' }
  }

  const { data: existingRows } = await admin
    .from('staff_conversation_members')
    .select('profile_id')
    .eq('conversation_id', parsed.data.conversationId)

  const existingIds = new Set((existingRows ?? []).map((row) => row.profile_id))
  const newMemberIds = [...new Set(parsed.data.memberIds)].filter((id) => !existingIds.has(id))

  if (newMemberIds.length === 0) {
    return { success: false, error: 'All selected staff are already in this group.' }
  }

  if (existingIds.size + newMemberIds.length > MAX_GROUP_MEMBERS) {
    return {
      success: false,
      error: `Groups can have at most ${MAX_GROUP_MEMBERS} members.`,
    }
  }

  const { data: validMembers } = await admin
    .from('profiles')
    .select('id')
    .eq('hotel_id', profile.hotel_id)
    .in('id', newMemberIds)

  if ((validMembers?.length ?? 0) !== newMemberIds.length) {
    return { success: false, error: 'One or more staff members are invalid.' }
  }

  const rows = newMemberIds.map((id) => ({
    conversation_id: parsed.data.conversationId,
    profile_id: id,
  }))

  const { error: memberError } = await admin.from('staff_conversation_members').insert(rows)
  if (memberError) return { success: false, error: memberError.message }

  await admin
    .from('staff_conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', parsed.data.conversationId)

  revalidateStaffMessagePaths()
  return { success: true, data: { addedCount: newMemberIds.length } }
}
