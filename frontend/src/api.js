import { demoResults } from './demo-results.js';
export class ApiError extends Error {
    constructor(status, message, fields = []) { super(message); this.status = status; this.fields = Array.isArray(fields) ? fields : []; }
}
export function validResult(data) {
    return data && typeof data.score === 'number' && Number.isFinite(data.score) && data.score >= 0 && data.score <= 1 && [0, 1].includes(data.prediction) && typeof data.model_version === 'string' && data.model_version.trim().length > 0;
}
export async function predict(payload, config, scenario = 'auto') {
    if (config.mode === 'demo') {
        await new Promise(resolve => setTimeout(resolve, 850));
        if (scenario === '422')
            throw new ApiError(422, 'Проверьте введённые данные.', [{ field: 'Age', message: 'Демонстрационная ошибка сервера: проверьте возраст.' }]);
        if (scenario === '503')
            throw new ApiError(503, 'Модель временно недоступна.');
        if (scenario === '500')
            throw new ApiError(500, 'Произошла внутренняя ошибка сервиса.');
        if (scenario === 'network')
            throw new ApiError(0, 'Не удалось подключиться к сервису.');
        if (scenario === 'auto') {
            const row = demoResults[`${payload.Age}|${payload.Previously_Insured}|${payload.Vehicle_Damage}`];
            if (!row) throw new ApiError(422, 'Проверьте введённые данные.');
            return { score: row[0], prediction: row[1], model_version: 'v1' };
        }
        const control = payload.Age === 42 && payload.Previously_Insured === 0 && payload.Vehicle_Damage === 'Yes';
        return scenario === 'negative' ? { score: 0.18, prediction: 0, model_version: 'demo' } : { score: control ? 0.7469023163926916 : 0.74, prediction: 1, model_version: control ? 'v1 (контрольный пример)' : 'demo' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs || 15000);
    try {
        const response = await fetch(`${String(config.apiBaseUrl || '').replace(/\/+$/, '')}/api/predict`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal, cache: 'no-store' });
        let body;
        try {
            body = await response.json();
        }
        catch {
            if (controller.signal.aborted)
                throw new ApiError(0, 'Время ожидания ответа истекло.');
            body = null;
        }
        if (!response.ok)
            throw new ApiError(response.status, typeof body?.error?.message === 'string' ? body.error.message : 'Сервис не смог обработать запрос.', body?.error?.fields);
        if (!validResult(body))
            throw new ApiError(502, 'Сервер вернул ответ неожиданного формата.');
        return body;
    }
    catch (error) {
        if (error instanceof ApiError)
            throw error;
        throw new ApiError(0, controller.signal.aborted ? 'Время ожидания ответа истекло.' : 'Не удалось подключиться к сервису.');
    }
    finally {
        clearTimeout(timer);
    }
}
