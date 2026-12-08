import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { DELIVERY_ZONES, type DeliveryZone } from '@nairobi-fruits/shared';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

interface AuthScreenProps {
  onSuccess?: () => void;
  onCancel?: () => void;
}

export function AuthScreen({ onSuccess, onCancel }: AuthScreenProps) {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deliveryZone, setDeliveryZone] = useState<DeliveryZone>('Kilimani');
  const [addressNotes, setAddressNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim() || !password) {
      Alert.alert('Missing details', 'Please enter your email and password.');
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim() || !phone.trim()) {
        Alert.alert('Missing details', 'Full name and Kenyan phone number are required.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signIn(email, password);
      } else {
        await signUp({
          fullName,
          phone,
          email,
          password,
          deliveryZone,
          addressNotes,
        });
      }
      onSuccess?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      Alert.alert('Error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.brand}>Nairobi Fresh Fruits</Text>
          <Text style={styles.subtitle}>
            Same-day farm-fresh fruit delivery in Kileleshwa, Kilimani &amp; Lavington
          </Text>
        </View>

        <View style={styles.toggleRow}>
          <Pressable
            style={[styles.toggleBtn, mode === 'signin' && styles.toggleActive]}
            onPress={() => setMode('signin')}
          >
            <Text style={[styles.toggleText, mode === 'signin' && styles.toggleTextActive]}>
              Sign In
            </Text>
          </Pressable>
          <Pressable
            style={[styles.toggleBtn, mode === 'signup' && styles.toggleActive]}
            onPress={() => setMode('signup')}
          >
            <Text style={[styles.toggleText, mode === 'signup' && styles.toggleTextActive]}>
              Create Account
            </Text>
          </Pressable>
        </View>

        {mode === 'signup' && (
          <>
            <Text style={styles.label}>Full Name</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Wanjiku Mwangi"
              value={fullName}
              onChangeText={setFullName}
            />

            <Text style={styles.label}>Phone Number (for M-Pesa &amp; SMS alerts)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. 0712 345 678"
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
            />

            <Text style={styles.label}>Delivery Zone</Text>
            <View style={styles.zoneRow}>
              {DELIVERY_ZONES.map((zone) => (
                <Pressable
                  key={zone}
                  style={[styles.zoneChip, deliveryZone === zone && styles.zoneChipActive]}
                  onPress={() => setDeliveryZone(zone)}
                >
                  <Text
                    style={[
                      styles.zoneChipText,
                      deliveryZone === zone && styles.zoneChipTextActive,
                    ]}
                  >
                    {zone}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Apartment / Gate Notes (Optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Argwings Kodhek Rd, Court B, House 4"
              value={addressNotes}
              onChangeText={setAddressNotes}
            />
          </>
        )}

        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          value={email}
          onChangeText={setEmail}
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          style={styles.input}
          placeholder="Minimum 6 characters"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <Pressable style={styles.submitBtn} onPress={handleSubmit} disabled={submitting}>
          {submitting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitText}>
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </Text>
          )}
        </Pressable>

        {onCancel && (
          <Pressable style={styles.cancelBtn} onPress={onCancel}>
            <Text style={styles.cancelText}>Continue browsing fruits</Text>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 20, paddingTop: 32 },
  header: { marginBottom: 24 },
  brand: { fontSize: 26, fontWeight: '800', color: COLORS.primaryDark },
  subtitle: { fontSize: 14, color: COLORS.textMuted, marginTop: 4, lineHeight: 20 },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
  },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  toggleActive: { backgroundColor: COLORS.surface },
  toggleText: { fontWeight: '600', color: COLORS.textMuted },
  toggleTextActive: { color: COLORS.primaryDark },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
  },
  zoneRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  zoneChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
  },
  zoneChipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  zoneChipText: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  zoneChipTextActive: { color: COLORS.primaryDark },
  submitBtn: {
    marginTop: 24,
    backgroundColor: COLORS.primary,
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  submitText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cancelBtn: { marginTop: 14, alignItems: 'center', paddingVertical: 10 },
  cancelText: { color: COLORS.primary, fontWeight: '600', fontSize: 14 },
});
