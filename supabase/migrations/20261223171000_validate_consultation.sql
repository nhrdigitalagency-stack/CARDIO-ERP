BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.cardio_consultation_exam_number;

CREATE OR REPLACE FUNCTION public.cardio_validate_consultation(p_consultation_id text, p_actor_id text)
RETURNS text
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  consultation public.consultations%ROWTYPE;
  actor_name text;
  patient_name text;
  exam_type text;
  validated_time timestamptz := now();
  control_date date;
  number_text text;
BEGIN
  SELECT * INTO consultation FROM public.consultations WHERE id = p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'missing';
  END IF;
  IF consultation.status = 'VALIDEE' THEN
    RETURN 'already_validated';
  END IF;

  SELECT concat_ws(' ', first_name, last_name) INTO actor_name
  FROM public.users WHERE id = p_actor_id AND is_active AND roles && ARRAY['ADMIN','MEDECIN'];
  IF NOT FOUND THEN
    RETURN 'forbidden';
  END IF;

  SELECT concat_ws(' ', first_name, last_name) INTO patient_name
  FROM public.patients WHERE id = consultation.patient_id;

  control_date := nullif(consultation.next_control_date, '')::date;

  INSERT INTO public.medical_records (id, patient_id, last_consultation_at, primary_doctor_id)
  VALUES ('record-' || gen_random_uuid(), consultation.patient_id, validated_time, consultation.doctor_id)
  ON CONFLICT (patient_id) DO UPDATE SET
    last_consultation_at = greatest(public.medical_records.last_consultation_at, excluded.last_consultation_at),
    primary_doctor_id = coalesce(public.medical_records.primary_doctor_id, excluded.primary_doctor_id),
    updated_at = validated_time;

  IF btrim(consultation.confirmed_diagnosis) <> '' THEN
    INSERT INTO public.diagnoses (id, patient_id, consultation_id, label, type, author_id)
    VALUES ('diagnosis-' || gen_random_uuid(), consultation.patient_id, consultation.id,
            btrim(consultation.confirmed_diagnosis), 'RETENU', p_actor_id);
  END IF;

  IF jsonb_array_length(consultation.prescription_lines) > 0 THEN
    INSERT INTO public.prescriptions (id, patient_id, consultation_id, doctor_id, date, lines, notes)
    VALUES ('prescription-' || gen_random_uuid(), consultation.patient_id, consultation.id, p_actor_id,
            consultation.date, consultation.prescription_lines, consultation.recommendations);
  END IF;

  FOR exam_type IN SELECT DISTINCT kind FROM unnest(consultation.prescribed_exams) AS kind ORDER BY kind LOOP
    IF NOT EXISTS (
      SELECT FROM public.examinations WHERE consultation_id = consultation.id AND type = exam_type
    ) THEN
      number_text := nextval('public.cardio_consultation_exam_number')::text;
      INSERT INTO public.examinations (id, exam_number, patient_id, prescribing_doctor_id, consultation_id, prescription_date, type)
      VALUES ('exam-' || gen_random_uuid(), 'EXM-C' || lpad(number_text, greatest(5, length(number_text)), '0'),
              consultation.patient_id, consultation.doctor_id, consultation.id, consultation.date, exam_type);
    END IF;
  END LOOP;

  IF control_date IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.follow_ups WHERE consultation_id = consultation.id AND type = 'CONTROLE_MEDICAL'
  ) THEN
    INSERT INTO public.follow_ups (id, patient_id, consultation_id, type, reason, due_date, assignee_id, history, created_by_id)
    VALUES ('followup-' || gen_random_uuid(), consultation.patient_id, consultation.id, 'CONTROLE_MEDICAL',
            'Contrôle post-consultation (' || consultation.reason || ')', control_date, consultation.doctor_id,
            jsonb_build_array(jsonb_build_object('at', validated_time, 'byId', p_actor_id, 'byName', actor_name,
            'action', 'Suivi programmé lors de la validation de consultation')), p_actor_id);

    INSERT INTO public.notifications (id, recipient_roles, event_type, title, message, link_module, related_entity_id)
    VALUES ('notification-' || gen_random_uuid(), ARRAY['ACCUEIL'], 'CONTROLE_A_PROGRAMMER',
            'Contrôle à programmer (' || patient_name || ')', 'Prochain contrôle recommandé vers le ' || control_date,
            'appointments', consultation.id);
  END IF;

  UPDATE public.appointments SET status = 'TERMINE', consultation_ended_at = validated_time, updated_at = validated_time
  WHERE id = consultation.appointment_id AND patient_id = consultation.patient_id;

  UPDATE public.consultations SET status = 'VALIDEE', validated_at = validated_time,
    validated_by_id = p_actor_id, updated_at = validated_time
  WHERE id = consultation.id;

  RETURN 'validated';
END;
$$;

REVOKE ALL ON FUNCTION public.cardio_validate_consultation(text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cardio_validate_consultation(text, text) TO service_role;
GRANT USAGE ON SEQUENCE public.cardio_consultation_exam_number TO service_role;

COMMIT;
