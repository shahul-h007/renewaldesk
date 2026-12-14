CREATE OR REPLACE FUNCTION public.consume_rate_limit(p_key text, p_window_seconds integer)
RETURNS TABLE (request_count integer, window_reset_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_key IS NULL OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'Invalid rate limit arguments';
  END IF;
  RETURN QUERY
  INSERT INTO public.rate_limit_entries AS e (key, count, reset_at)
  VALUES (p_key, 1, clock_timestamp() + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN e.reset_at <= clock_timestamp() THEN 1 ELSE e.count + 1 END,
    reset_at = CASE WHEN e.reset_at <= clock_timestamp()
      THEN clock_timestamp() + make_interval(secs => p_window_seconds) ELSE e.reset_at END
  RETURNING e.count::integer, e.reset_at;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer) TO service_role;
