export function validate(data, schema) {
    const errors = {};
    for (const name of schema.required) {
        const value = data[name], rule = schema.properties[name];
        if (value === undefined || value === null || value === '') {
            errors[name] = 'Заполните обязательное поле.';
            continue;
        }
        if (rule.type === 'integer' && !Number.isInteger(value)) {
            errors[name] = 'Укажите целое число.';
            continue;
        }
        if (rule.type === 'string' && typeof value !== 'string') {
            errors[name] = 'Выберите допустимое значение.';
            continue;
        }
        if (rule.enum && !rule.enum.includes(value)) {
            errors[name] = 'Выберите допустимое значение.';
            continue;
        }
        if ((rule.minimum !== undefined && value < rule.minimum) || (rule.maximum !== undefined && value > rule.maximum))
            errors[name] = `Допустимый диапазон: от ${rule.minimum} до ${rule.maximum} лет.`;
    }
    return errors;
}
